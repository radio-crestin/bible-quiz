// The page holds both languages: Romanian first, English for who asks for it, remembered on their device.
const page = document.documentElement;
try { if (localStorage.getItem("lang") === "en") page.lang = "en"; } catch {}
addEventListener("DOMContentLoaded", () => {
  const button = document.getElementById("lang");
  button.hidden = false;
  button.addEventListener("click", () => {
    page.lang = page.lang === "ro" ? "en" : "ro";
    try { localStorage.setItem("lang", page.lang); } catch {}
  });
});
