-- Techies Prompter: favourite take (TOOLS-500 spike).
--
-- Add once in OBS > Tools > Scripts. When the Prompter stars a take, it writes the take's name into
-- this OBS profile's settings (section "TechiesPrompter", key "Favourites"). This script reads that
-- setting every two seconds and puts "0-" in front of the favourite take's files in the record folder,
-- taking it off the scene's other takes. It renames a file only once OBS has finished with it: not
-- while OBS records (or has paused) that take, not while the file still grows, and, with
-- "Automatically remux to mp4" on, not before the mp4 is there (or three minutes have passed). While
-- OBS records but does not say which file, it waits for Stop. It never replaces a file that is
-- already there, and it touches nothing outside the scene folders the Prompter names.

obs = obslua

local CATEGORY, NAME = "TechiesPrompter", "Favourites"
local MARK = "0-"
local LOOK_MS = 2000
local UNSURE_LOOKS = 90 -- 90 looks of 2 s: how long a remux that does not come is waited for

local sizes = {} -- full path -> size at the last look
local seen = {} -- full path of an mkv -> the look it was first seen without its mp4
local logged = {} -- warnings already written, so each is written once
local settled = false -- every move of the current favourites is done
local value = nil -- the favourites as last read
local dir = nil -- the record folder, without a slash at the end
local looks = 0

local function warn_once(text)
  if logged[text] then return end
  logged[text] = true
  obs.script_log(obs.LOG_WARNING, text)
end

local function read_dir()
  local path = obs.obs_frontend_get_current_record_output_path()
  path = path and path:gsub("[/\\]+$", "") or ""
  dir = path ~= "" and path or nil
end

-- The value lists "project/NN-title/scene-NN-title-take-NN", one per scene folder, newest first,
-- joined by "|". An empty file part ("project/NN-title/") means that scene has no favourite now.
-- Returns { folder = "project/NN-title", base = "NN-title", take = number or nil } per good entry.
local function parse(text)
  local out, folders = {}, {}
  for entry in (text or ""):gmatch("[^|]+") do
    local project, base, file = entry:match("^([%l%d%-]+)/(%d%d%d?%-[%l%d%-]+)/(.*)$")
    local take
    if project and file ~= "" then
      take = file:match("^scene%-" .. base:gsub("%-", "%%-") .. "%-take%-(%d%d+)$")
      if not take then project = nil end
    end
    if not project then
      warn_once("Techies Prompter: left out a favourite that is not a take name: " .. entry)
    elseif not folders[project .. "/" .. base] then
      folders[project .. "/" .. base] = true
      out[#out + 1] = { folder = project .. "/" .. base, base = base, take = take and tonumber(take) }
    end
  end
  return out
end

local function list(folder)
  local names = {}
  local d = obs.os_opendir(folder)
  if not d then return names end
  while true do
    local entry = obs.os_readdir(d)
    if not entry then break end
    if not entry.directory and entry.d_name ~= "." and entry.d_name ~= ".." then
      names[#names + 1] = entry.d_name
    end
  end
  obs.os_closedir(d)
  table.sort(names)
  return names
end

-- The file OBS writes now, with "/" between folders, "" when OBS records but does not say which,
-- or nil when OBS does not record (a paused recording still counts as recording).
local function recording_file()
  if not obs.obs_frontend_recording_active() then return nil end
  local output = obs.obs_frontend_get_recording_output()
  if not output then return "" end
  local settings = obs.obs_output_get_settings(output)
  local file = obs.obs_data_get_string(settings, "path")
  if file == "" then file = obs.obs_data_get_string(settings, "url") end
  obs.obs_data_release(settings)
  obs.obs_output_release(output)
  return (file:gsub("\\", "/"))
end

-- The take number OBS is recording in this scene folder, true when it cannot tell, or nil.
-- The Prompter puts OBS's own file name format back as soon as a take starts, so only the
-- recording output knows the file. Split parts keep the take's name, so they count too.
local function recording_take(fav, pattern)
  local file = recording_file()
  if file == nil then return nil end
  if file == "" then return true end
  local folder, name = file:match("^(.*)/([^/]*)$")
  if not folder or folder:sub(-#fav.folder - 1) ~= "/" .. fav.folder then return nil end
  if name:sub(1, #MARK) == MARK then name = name:sub(#MARK + 1) end
  return tonumber(name:match(pattern))
end

-- Whether OBS may still be busy with this take's files. Looks at every file, so sizes stay current.
local function busy(take, files, path, here, writing)
  local now = writing == true or writing == take
  local remux = obs.config_get_bool(obs.obs_frontend_get_profile_config(), "Video", "AutoRemux")
  for _, file in ipairs(files) do
    local full = path .. file.name
    local size = obs.os_get_file_size(full)
    if sizes[full] ~= size then now = true end
    sizes[full] = size
    local stem = file.name:match("^(.*)%.mkv$")
    if remux and stem and not here[stem .. ".mp4"] then
      seen[full] = seen[full] or looks
      if looks - seen[full] < UNSURE_LOOKS then now = true end
    end
  end
  return now
end

-- One scene folder: the moves it still needs. Returns true when nothing is left to do.
local function tidy(fav)
  local names = list(dir .. "/" .. fav.folder)
  local path = dir .. "/" .. fav.folder .. "/"
  local here, takes = {}, {}
  local pattern = "^scene%-" .. fav.base:gsub("%-", "%%-") .. "%-take%-(%d%d+)"
  for _, n in ipairs(names) do
    here[n] = true
    local marked = n:sub(1, #MARK) == MARK
    local plain = marked and n:sub(#MARK + 1) or n
    local take = tonumber(plain:match(pattern))
    if take then
      takes[take] = takes[take] or {}
      table.insert(takes[take], { name = n, marked = marked, plain = plain })
    end
  end
  local unmark, mark, done = {}, {}, true
  local writing = recording_take(fav, pattern)
  for take, files in pairs(takes) do
    local moves = {}
    for _, file in ipairs(files) do
      if file.marked and take ~= fav.take then
        moves[#moves + 1] = { list = unmark, from = file.name, to = file.plain }
      elseif not file.marked and take == fav.take then
        moves[#moves + 1] = { list = mark, from = file.name, to = MARK .. file.name }
      end
    end
    if busy(take, files, path, here, writing) then
      if #moves > 0 then done = false end
    else
      for _, m in ipairs(moves) do table.insert(m.list, m) end
    end
  end
  local function by_name(a, b) return a.from < b.from end
  table.sort(unmark, by_name)
  table.sort(mark, by_name)
  for _, group in ipairs({ unmark, mark }) do
    for _, m in ipairs(group) do
      local from, to = path .. m.from, path .. m.to
      if obs.os_file_exists(to) then
        warn_once("Techies Prompter: did not rename " .. from .. ": " .. to .. " is already there")
      elseif obs.os_rename(from, to) == 0 then
        sizes[to], seen[to] = sizes[from], seen[from]
        sizes[from], seen[from] = nil, nil
      else
        warn_once("Techies Prompter: could not rename " .. from .. " yet (still open?); trying again")
        done = false
      end
    end
  end
  return done
end

local function look()
  looks = looks + 1
  local now = obs.config_get_string(obs.obs_frontend_get_profile_config(), CATEGORY, NAME)
  if now ~= value then
    value, settled = now, false
    read_dir()
  end
  if settled or not dir or not value then return end
  local all = true
  for _, fav in ipairs(parse(value)) do
    if not tidy(fav) then all = false end
  end
  settled = all
end

local function on_event(event)
  if event == obs.OBS_FRONTEND_EVENT_RECORDING_STARTED
    or event == obs.OBS_FRONTEND_EVENT_RECORDING_STOPPED
    or event == obs.OBS_FRONTEND_EVENT_PROFILE_CHANGED then
    settled = false
    read_dir()
  end
end

function script_description()
  return "Techies Prompter: puts \"0-\" in front of the favourite take's files once OBS has finished "
    .. "with them, and takes it off the scene's other takes. The Prompter says which take is the favourite."
end

function script_load(settings)
  read_dir()
  obs.obs_frontend_add_event_callback(on_event)
  obs.timer_add(look, LOOK_MS)
end

function script_unload()
  obs.timer_remove(look)
  obs.obs_frontend_remove_event_callback(on_event)
end
