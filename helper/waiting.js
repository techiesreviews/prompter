// The main screen's waiting page: it asks for full screen (F11) while the window is not full screen,
// the same test as the Prompter's own waiting page (isFullScreen in the Prompter's src/main-screen.mjs).
const line = document.querySelector(".full");
const full = matchMedia("(display-mode: fullscreen)");
function draw() {
  line.hidden = full.matches || Boolean(document.fullscreenElement)
    || (innerWidth >= screen.width && innerHeight >= screen.height && outerWidth >= screen.width && outerHeight >= screen.height);
}
addEventListener("resize", draw);
full.addEventListener("change", draw);
draw();
