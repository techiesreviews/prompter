-- A stand-in for OBS's obslua, for the favourite-take add-on's tests (TOOLS-500 spike).
-- It keeps only what the add-on uses: a small file system in memory, the profile settings,
-- the record folder, the recording flag, timers, frontend events and the script log.

local fake = {}

fake.LOG_INFO, fake.LOG_WARNING, fake.LOG_ERROR = 300, 200, 100
fake.OBS_FRONTEND_EVENT_RECORDING_STARTED = 8
fake.OBS_FRONTEND_EVENT_RECORDING_STOPPED = 10
fake.OBS_FRONTEND_EVENT_PROFILE_CHANGED = 22
fake.OBS_FRONTEND_EVENT_SCRIPTING_SHUTDOWN = 34

-- Starts afresh: no files, an empty profile, "D:/Stream" as the record folder, not recording.
function fake.reset()
  fake.files = {} -- full path -> size in bytes
  fake.locked = {} -- full path -> true: still open, a rename fails
  fake.profile = {} -- "Section/Name" -> string
  fake.record_dir = "D:/Stream"
  fake.recording = false
  fake.recording_path = nil -- the file the recording output writes to, as its settings say
  fake.held = 0 -- outputs and settings handed out and not yet released
  fake.timers = {} -- callback -> ms
  fake.callbacks = {}
  fake.logs = {}
  fake.renames = {} -- "from -> to", in order, the ones that worked
  fake.written = {} -- full path -> text, the files the add-on wrote
  fake.writes = 0
end
fake.reset()

-- Profile settings, the way obs-websocket's SetProfileParameter leaves them.
local config = {}
function fake.obs_frontend_get_profile_config() return config end
function fake.config_get_string(cfg, section, name)
  assert(cfg == config, "a config the fake does not know")
  return fake.profile[section .. "/" .. name]
end
function fake.config_get_bool(cfg, section, name)
  local v = fake.config_get_string(cfg, section, name)
  return v == "true" or v == "1"
end
function fake.config_set_string(cfg, section, name, value)
  assert(cfg == config, "a config the fake does not know")
  assert(type(value) == "string", "config_set_string takes a string")
  fake.profile[section .. "/" .. name] = value
end

function fake.obs_frontend_get_current_record_output_path() return fake.record_dir end
function fake.obs_frontend_recording_active() return fake.recording end

-- The recording output and its settings. Each must be released, like in OBS.
function fake.obs_frontend_get_recording_output()
  if not fake.recording then return nil end
  fake.held = fake.held + 1
  return { output = true }
end
function fake.obs_output_get_settings(output)
  assert(output and output.output, "not an output")
  fake.held = fake.held + 1
  return { data = { path = fake.recording_path } }
end
function fake.obs_data_get_string(data, name)
  assert(data and data.data, "not settings")
  return data.data[name] or ""
end
function fake.obs_data_release(data) assert(data and data.data) fake.held = fake.held - 1 end
function fake.obs_output_release(output) assert(output and output.output) fake.held = fake.held - 1 end

-- Folders exist when a file lies somewhere under them.
local function children(path)
  local prefix = path .. "/"
  local seen, list = {}, {}
  for full in pairs(fake.files) do
    if full:sub(1, #prefix) == prefix then
      local rest = full:sub(#prefix + 1)
      local name, more = rest:match("^([^/]+)(/?)")
      if name and not seen[name] then
        seen[name] = true
        list[#list + 1] = { d_name = name, directory = more == "/" }
      end
    end
  end
  return list
end

function fake.os_opendir(path)
  local list = children(path)
  if #list == 0 then return nil end
  table.sort(list, function(a, b) return a.d_name < b.d_name end)
  -- Like a real folder, "." and ".." come first.
  table.insert(list, 1, { d_name = "..", directory = true })
  table.insert(list, 1, { d_name = ".", directory = true })
  return { list = list, at = 0 }
end
function fake.os_readdir(dir)
  dir.at = dir.at + 1
  return dir.list[dir.at]
end
function fake.os_closedir(dir) dir.closed = true end

function fake.os_file_exists(path) return fake.files[path] ~= nil end
function fake.os_get_file_size(path) return fake.files[path] or -1 end

-- 0 when it worked. Like rename(2) on Linux and macOS it would replace a file already there;
-- the add-on must look first.
function fake.os_rename(from, to)
  if fake.files[from] == nil or fake.locked[from] then return -1 end
  fake.files[to] = fake.files[from]
  fake.files[from] = nil
  fake.renames[#fake.renames + 1] = from .. " -> " .. to
  return 0
end

-- Writes a whole text file (true when it worked), as util/platform.h's os_quick_write_utf8_file.
-- Like a real disk, it fails when the folder is not there.
function fake.os_quick_write_utf8_file(path, text, len, marker)
  assert(type(text) == "string" and len == #text, "the length is the text's bytes")
  assert(marker == false, "no byte order mark: a plain .md file")
  local folder = path:match("^(.*)/[^/]+$")
  if not folder or #children(folder) == 0 then return false end
  fake.files[path] = len
  fake.written[path] = text
  fake.writes = fake.writes + 1
  return true
end

function fake.timer_add(fn, ms) fake.timers[fn] = ms end
function fake.timer_remove(fn) fake.timers[fn] = nil end
function fake.obs_frontend_add_event_callback(fn) fake.callbacks[#fake.callbacks + 1] = fn end
function fake.obs_frontend_remove_event_callback(fn)
  for i, f in ipairs(fake.callbacks) do if f == fn then table.remove(fake.callbacks, i) return end end
end
function fake.script_log(level, msg) fake.logs[#fake.logs + 1] = { level = level, msg = msg } end

-- For the tests: run every timer once (one "look").
function fake.tick(times)
  for _ = 1, times or 1 do
    local fns = {}
    for fn in pairs(fake.timers) do fns[#fns + 1] = fn end
    for _, fn in ipairs(fns) do fn() end
  end
end
-- For the tests: OBS sends a frontend event.
function fake.event(e)
  for _, fn in ipairs(fake.callbacks) do fn(e) end
end
function fake.timer_count()
  local n = 0
  for _ in pairs(fake.timers) do n = n + 1 end
  return n
end

return fake
