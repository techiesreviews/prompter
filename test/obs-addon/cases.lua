-- The favourite-take add-on's cases (TOOLS-500 spike), against the stand-in OBS in fake.lua.
-- Run: luajit test/obs-addon/cases.lua <add-on.lua> <fake.lua>. Prints "ok - name" or
-- "not ok - name: why" per case, then "1..N". test/obs-addon.test.mjs runs it under node --test.

local addon, fakepath = arg[1], arg[2]
local fake = dofile(fakepath)

local F = "D:/Stream/proj/02-intro/"
local G = "D:/Stream/proj/03-demo/"
local T1 = "scene-02-intro-take-01"
local T3 = "scene-02-intro-take-03"
local T4 = "scene-02-intro-take-04"
local FAV3 = "proj/02-intro/" .. T3

local cases = {}
local function case(name, fn) cases[#cases + 1] = { name = name, fn = fn } end

-- A fresh OBS with these files ({ [path] = size }) and profile settings, and the add-on loaded in it.
local function start(files, profile, more)
  fake.reset()
  for path, size in pairs(files or {}) do fake.files[path] = size end
  for key, value in pairs(profile or {}) do fake.profile[key] = value end
  if more then more() end
  obslua = fake
  dofile(addon)
  script_load(nil)
end
local function has(path) return fake.files[path] ~= nil end
local function check(ok, why) if not ok then error(why, 2) end end
local function warnings()
  local n = 0
  for _, l in ipairs(fake.logs) do if l.level == fake.LOG_WARNING then n = n + 1 end end
  return n
end
local NO_REMUX = { ["Video/AutoRemux"] = "false" }
local function with(t, extra)
  local out = {}
  for k, v in pairs(t) do out[k] = v end
  for k, v in pairs(extra) do out[k] = v end
  return out
end

case("marks the favourite only once its file stops growing", function()
  start({ [F .. T1 .. ".mkv"] = 100, [F .. T3 .. ".mkv"] = 200 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }))
  fake.tick()
  check(has(F .. T3 .. ".mkv"), "the first look only learns the size")
  fake.files[F .. T3 .. ".mkv"] = 300
  fake.tick()
  check(has(F .. T3 .. ".mkv"), "the file grew: not yet")
  fake.tick()
  check(has(F .. "0-" .. T3 .. ".mkv"), "two equal looks: marked")
  check(has(F .. T1 .. ".mkv"), "another take is left alone")
end)

case("with remux on, waits for the mp4 and then marks both files", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, { ["Video/AutoRemux"] = "true", ["TechiesPrompter/Favourites"] = FAV3 })
  fake.tick(5)
  check(has(F .. T3 .. ".mkv"), "no mp4 yet: waits")
  fake.files[F .. T3 .. ".mp4"] = 150
  fake.tick()
  check(has(F .. T3 .. ".mkv"), "the mp4 just came: its size is not known yet")
  fake.tick()
  check(has(F .. "0-" .. T3 .. ".mkv") and has(F .. "0-" .. T3 .. ".mp4"), "both marked")
end)

case("a remux that never comes: the mkv is marked after 90 looks", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, { ["Video/AutoRemux"] = "true", ["TechiesPrompter/Favourites"] = FAV3 })
  fake.tick(90)
  check(has(F .. T3 .. ".mkv"), "still waiting at 90 looks")
  fake.tick()
  check(has(F .. "0-" .. T3 .. ".mkv"), "marked at look 91")
end)

case("a new favourite in the same scene: the old one loses its mark first", function()
  start({ [F .. "0-" .. T1 .. ".mkv"] = 100, [F .. T3 .. ".mkv"] = 200 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }))
  fake.tick(2)
  check(#fake.renames == 2, "two renames, got " .. #fake.renames)
  check(fake.renames[1] == F .. "0-" .. T1 .. ".mkv -> " .. F .. T1 .. ".mkv", "the old mark off first: " .. fake.renames[1])
  check(fake.renames[2] == F .. T3 .. ".mkv -> " .. F .. "0-" .. T3 .. ".mkv", "then the new one: " .. fake.renames[2])
end)

case("the favourite changing while OBS runs moves the mark", function()
  start({ [F .. T1 .. ".mkv"] = 100, [F .. T3 .. ".mkv"] = 200 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }))
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "take 3 marked")
  fake.profile["TechiesPrompter/Favourites"] = "proj/02-intro/" .. T1
  fake.tick(3)
  check(has(F .. "0-" .. T1 .. ".mkv") and has(F .. T3 .. ".mkv"), "the mark moved to take 1")
end)

case("never replaces a file that is already there", function()
  start({ [F .. T3 .. ".mkv"] = 200, [F .. "0-" .. T3 .. ".mkv"] = 999 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }))
  fake.tick(3)
  check(#fake.renames == 0, "no rename")
  check(fake.files[F .. "0-" .. T3 .. ".mkv"] == 999, "the file there is kept")
end)

case("taking the mark off never replaces the plain file, and says so once", function()
  start({ [F .. "0-" .. T1 .. ".mkv"] = 100, [F .. T1 .. ".mkv"] = 999, [F .. T3 .. ".mkv"] = 200 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }))
  fake.tick(3)
  check(has(F .. "0-" .. T1 .. ".mkv") and fake.files[F .. T1 .. ".mkv"] == 999, "both take 1 files kept as they were")
  check(has(F .. "0-" .. T3 .. ".mkv"), "the favourite is still marked")
  check(warnings() == 1, "one warning, got " .. warnings())
end)

case("another profile's record folder is read when OBS switches profile", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    function() fake.record_dir = "D:/Old" end)
  fake.tick(2)
  check(#fake.renames == 0, "nothing in the old folder")
  fake.record_dir = "D:/Stream"
  fake.event(fake.OBS_FRONTEND_EVENT_PROFILE_CHANGED)
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "marked in the new folder")
end)

case("a file still open is tried again, and its failure is logged once", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    function() fake.locked[F .. T3 .. ".mkv"] = true end)
  fake.tick(2)
  check(has(F .. T3 .. ".mkv"), "open: not renamed")
  check(warnings() == 1, "one warning, got " .. warnings())
  fake.tick(3)
  check(warnings() == 1, "still one warning, got " .. warnings())
  fake.locked[F .. T3 .. ".mkv"] = nil
  fake.tick()
  check(has(F .. "0-" .. T3 .. ".mkv"), "closed: marked")
end)

-- The Prompter puts OBS's own file name format back as soon as a take starts, so the add-on asks
-- the recording output which file it writes, not the profile.
local DATE_FORMAT = { ["Output/FilenameFormatting"] = "%CCYY-%MM-%DD %hh-%mm-%ss" }
local function recording(path) return function() fake.recording, fake.recording_path = true, path end end

case("the take OBS is still recording (or has paused) is left alone until Stop", function()
  start({ [F .. T3 .. ".mkv"] = 200 },
    with(NO_REMUX, with(DATE_FORMAT, { ["TechiesPrompter/Favourites"] = FAV3 })),
    recording(F .. T3 .. ".mkv"))
  fake.tick(5)
  check(has(F .. T3 .. ".mkv"), "recording: not renamed, even with a steady size")
  check(fake.held == 0, "every output and settings released, " .. fake.held .. " held")
  fake.recording, fake.recording_path = false, nil
  fake.event(fake.OBS_FRONTEND_EVENT_RECORDING_STOPPED)
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "stopped: marked")
end)

case("a later split part being recorded holds the whole take back", function()
  start({ [F .. T3 .. ".mkv"] = 200, [F .. T3 .. " (2).mkv"] = 50 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    recording(F .. T3 .. " (2).mkv"))
  fake.tick(4)
  check(has(F .. T3 .. ".mkv") and has(F .. T3 .. " (2).mkv"), "no part renamed while a part records")
end)

case("Windows back slashes in the recording path are understood", function()
  start({ [F .. T3 .. ".mkv"] = 200 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    recording("D:\\Stream\\proj\\02-intro\\" .. T3 .. ".mkv"))
  fake.tick(4)
  check(has(F .. T3 .. ".mkv"), "recording: not renamed")
end)

case("while recording, a recording path it cannot read holds every favourite back", function()
  start({ [F .. T3 .. ".mkv"] = 200 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    recording(nil))
  fake.tick(4)
  check(has(F .. T3 .. ".mkv"), "unknown file: waits for Stop")
  check(fake.held == 0, "released, " .. fake.held .. " held")
end)

case("another take recording in the same scene does not hold the favourite back", function()
  start({ [F .. T3 .. ".mkv"] = 200, [F .. T4 .. ".mkv"] = 10 },
    with(NO_REMUX, with(DATE_FORMAT, { ["TechiesPrompter/Favourites"] = FAV3 })),
    recording(F .. T4 .. ".mkv"))
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "take 3 marked")
  check(has(F .. T4 .. ".mkv"), "take 4 untouched")
end)

case("the same take number recording in another scene does not hold the favourite back", function()
  start({ [F .. T3 .. ".mkv"] = 200, [G .. "scene-03-demo-take-03.mkv"] = 10 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    recording(G .. "scene-03-demo-take-03.mkv"))
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "take 3 of scene 02 marked")
end)

case("split recording: every part of the take gets the mark", function()
  start({ [F .. T3 .. ".mkv"] = 200, [F .. T3 .. " (2).mkv"] = 200, [F .. T3 .. "_3.mkv"] = 50 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }))
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "part 1")
  check(has(F .. "0-" .. T3 .. " (2).mkv"), "part 2")
  check(has(F .. "0-" .. T3 .. "_3.mkv"), "part 3, OBS's name without spaces")
end)

case("split recording with remux: each part waits for its own mp4", function()
  start({ [F .. T3 .. ".mkv"] = 200, [F .. T3 .. ".mp4"] = 180, [F .. T3 .. " (2).mkv"] = 200 },
    { ["Video/AutoRemux"] = "true", ["TechiesPrompter/Favourites"] = FAV3 })
  fake.tick(3)
  check(has(F .. T3 .. ".mkv") and has(F .. T3 .. " (2).mkv"), "part 2 has no mp4 yet: the take waits")
  fake.files[F .. T3 .. " (2).mp4"] = 170
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv") and has(F .. "0-" .. T3 .. ".mp4"), "part 1 marked")
  check(has(F .. "0-" .. T3 .. " (2).mkv") and has(F .. "0-" .. T3 .. " (2).mp4"), "part 2 marked")
end)

case("two scene folders in one value", function()
  start({ [F .. T3 .. ".mkv"] = 200, [G .. "scene-03-demo-take-01.mkv"] = 300 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = "proj/03-demo/scene-03-demo-take-01|" .. FAV3 }))
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "the first folder")
  check(has(G .. "0-scene-03-demo-take-01.mkv"), "the second folder")
end)

case("a scene with no favourite any more: the mark comes off", function()
  start({ [F .. "0-" .. T3 .. ".mkv"] = 200, [F .. T1 .. ".mkv"] = 100 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = "proj/02-intro/" }))
  fake.tick(2)
  check(has(F .. T3 .. ".mkv") and has(F .. T1 .. ".mkv"), "no 0- left")
end)

case("a name that would leave the record folder is refused, and logged once", function()
  start({ [F .. T3 .. ".mkv"] = 200, ["D:/x.mkv"] = 1 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = "../02-intro/" .. T3 .. "|proj/../" .. T3 .. "|" .. FAV3 }))
  fake.tick(3)
  check(has(F .. "0-" .. T3 .. ".mkv"), "the good name still works")
  check(#fake.renames == 1, "only that rename, got " .. #fake.renames)
  check(warnings() == 2, "one warning per bad name, got " .. warnings())
end)

case("a file name that only looks like the take is left alone", function()
  start({ [F .. T3 .. "1.mkv"] = 200, [F .. "notes.txt"] = 5, [F .. T3 .. ".mkv"] = 100 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }))
  fake.tick(2)
  check(has(F .. T3 .. "1.mkv"), "take 31 is not take 3")
  check(has(F .. "notes.txt"), "other files stay")
  check(has(F .. "0-" .. T3 .. ".mkv"), "take 3 marked")
end)

case("no record folder known: nothing happens", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    function() fake.record_dir = "" end)
  fake.tick(3)
  check(#fake.renames == 0, "no rename")
end)

case("a record folder written with a slash at the end still works", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3 }),
    function() fake.record_dir = "D:/Stream/" end)
  fake.tick(2)
  check(has(F .. "0-" .. T3 .. ".mkv"), "marked")
end)

case("nothing starred yet: nothing happens", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, NO_REMUX)
  fake.tick(3)
  check(#fake.renames == 0, "no rename")
end)

case("removing the add-on stops its timer", function()
  start({}, NO_REMUX)
  check(fake.timer_count() == 1, "one timer while loaded")
  script_unload()
  check(fake.timer_count() == 0, "none after")
end)

case("says in plain words what it does", function()
  start({}, NO_REMUX)
  local text = script_description()
  check(type(text) == "string" and text:find("0%-") and text:find("favourite"), "a description that names the 0- mark")
end)

-- The Prompter's best-takes.md text, as it sends it: "project|" and the text in %XX form.
local function best(project, text)
  return project .. "|" .. text:gsub("[^%w%-_%.!~%*'%(%)]", function(c) return string.format("%%%02X", c:byte()) end)
end
local MD = "# Proj: best takes\nUpdated 5 Dec 2026\n\n- 02 Intro: take 3 of 3\n  02-intro/0-scene-02-intro-take-03\n"
local MD_PATH = "D:/Stream/proj/best-takes.md"

case("tells the Prompter it runs: the time, written at once and on every look", function()
  start({}, NO_REMUX)
  local first = tonumber(fake.profile["TechiesPrompter/AddOn"])
  check(first and math.abs(first - os.time()) <= 2, "the time in seconds, got " .. tostring(fake.profile["TechiesPrompter/AddOn"]))
  fake.profile["TechiesPrompter/AddOn"] = "1"
  fake.tick()
  check(tonumber(fake.profile["TechiesPrompter/AddOn"]) >= first, "written again on the look")
end)

case("taken out of OBS: the time is cleared, so the Prompter says the add-on is missing", function()
  start({}, NO_REMUX)
  script_unload()
  check(fake.profile["TechiesPrompter/AddOn"] == "", "cleared, got " .. tostring(fake.profile["TechiesPrompter/AddOn"]))
end)

case("writes best-takes.md in the project's folder from the Prompter's text", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3, ["TechiesPrompter/BestTakes"] = best("proj", MD) }))
  fake.tick()
  check(fake.written[MD_PATH] == MD, "the text as the Prompter sent it, got " .. tostring(fake.written[MD_PATH]))
  fake.tick(3)
  check(fake.writes == 1, "written once while it stays the same, got " .. fake.writes)
end)

case("the star moved: best-takes.md is written again with the new text", function()
  start({ [F .. T3 .. ".mkv"] = 200, [F .. T4 .. ".mkv"] = 200 },
    with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3, ["TechiesPrompter/BestTakes"] = best("proj", MD) }))
  fake.tick()
  local moved = MD:gsub("take 3 of 3", "take 4 of 4"):gsub("take%-03", "take-04")
  fake.profile["TechiesPrompter/Favourites"] = "proj/02-intro/" .. T4
  fake.profile["TechiesPrompter/BestTakes"] = best("proj", moved)
  fake.tick()
  check(fake.written[MD_PATH] == moved, "the new text")
  check(fake.writes == 2, "two writes, got " .. fake.writes)
end)

case("best-takes.md sent before the favourites name its project is written once they do", function()
  start({ [F .. T3 .. ".mkv"] = 200 }, with(NO_REMUX, { ["TechiesPrompter/BestTakes"] = best("proj", MD) }))
  fake.tick()
  check(fake.writes == 0, "no favourite names the project yet: nothing written")
  fake.profile["TechiesPrompter/Favourites"] = FAV3
  fake.tick()
  check(fake.written[MD_PATH] == MD, "written once a favourite names it, got " .. tostring(fake.written[MD_PATH]))
end)

case("two projects' best-takes.md in one value: each written in its own folder", function()
  local OTHER_MD = "# Other: best takes\n"
  local OTHER_PATH = "D:/Stream/other/best-takes.md"
  start({ [F .. T3 .. ".mkv"] = 200, ["D:/Stream/other/01-hi/scene-01-hi-take-01.mkv"] = 100 },
    with(NO_REMUX, {
      ["TechiesPrompter/Favourites"] = "other/01-hi/scene-01-hi-take-01|" .. FAV3,
      ["TechiesPrompter/BestTakes"] = best("other", OTHER_MD) .. " " .. best("proj", MD),
    }))
  fake.tick()
  check(fake.written[MD_PATH] == MD, "proj's text, got " .. tostring(fake.written[MD_PATH]))
  check(fake.written[OTHER_PATH] == OTHER_MD, "other's text, got " .. tostring(fake.written[OTHER_PATH]))
  fake.profile["TechiesPrompter/BestTakes"] = best("proj", MD .. "more\n") .. " " .. best("other", OTHER_MD)
  fake.tick()
  check(fake.writes == 3, "only the project whose text changed is written again, got " .. fake.writes)
end)

case("best-takes.md only in a project folder the favourites name and that is there", function()
  local files = { [F .. T3 .. ".mkv"] = 200, ["D:/Stream/other/01-hi/scene-01-hi-take-01.mkv"] = 100 }
  for _, bad in ipairs({
    best("other", MD), -- a folder there, but no favourite names it
    best("../proj", MD), -- not a project name
    best("Proj", MD),
    "proj", -- no text part
  }) do
    start(files, with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3, ["TechiesPrompter/BestTakes"] = bad }))
    fake.tick(2)
    check(fake.writes == 0, "nothing written for " .. bad)
  end
  start({}, with(NO_REMUX, { ["TechiesPrompter/Favourites"] = FAV3, ["TechiesPrompter/BestTakes"] = best("proj", MD) }))
  fake.tick(2)
  check(fake.writes == 0, "the project's folder is not there: nothing written")
  check(warnings() == 1, "one warning in the script log, got " .. warnings())
end)

local failed = 0
for _, c in ipairs(cases) do
  local ok, err = pcall(c.fn)
  if ok then
    print("ok - " .. c.name)
  else
    failed = failed + 1
    print("not ok - " .. c.name .. ": " .. tostring(err):gsub("\n", " "))
  end
end
print("1.." .. #cases)
os.exit(failed == 0 and 0 or 1)
