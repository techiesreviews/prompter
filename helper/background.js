// The Techies Prompter helper's background: one main screen window per Prompter tab, a real tab per
// page in it. The logic lives in screen.js, so tests can run it without a browser.
import { startHelper } from "./screen.js";

startHelper(chrome);
