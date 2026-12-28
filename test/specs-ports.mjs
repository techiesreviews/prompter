// The ports the browser suites' stand-ins listen on for OBS (the page's default 127.0.0.1:4455) and
// CamFrame (127.0.0.1:47833). `kit specs` gives each of its browsers ports of its own and maps the page's
// fixed addresses to them (Chromium's host resolver rules), so suites in different browsers never meet;
// the page still sees and names its own fixed address.
export const OBS_PORT = Number(process.env.KIT_SPECS_OBS_PORT) || 4455;
export const CAMFRAME_PORT = Number(process.env.KIT_SPECS_CAMFRAME_PORT) || 47833;

/** For a suite that starts a Chromium of its own (helper.mjs, for the extension): the same mapping as
 * the browser `kit specs` gave it, or nothing when the ports are the page's own. */
export const PORT_ARGS = OBS_PORT === 4455 && CAMFRAME_PORT === 47833 ? [] : [`--host-resolver-rules=${[["4455", OBS_PORT], ["47833", CAMFRAME_PORT]].flatMap(([from, to]) => [`MAP 127.0.0.1:${from} 127.0.0.1:${to}`, `MAP localhost:${from} 127.0.0.1:${to}`]).join(", ")}`];
