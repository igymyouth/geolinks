const input = document.getElementById("link-filter");
const groups = Array.from(document.querySelectorAll("[data-link-group]"));

input?.addEventListener("input", () => {
  const q = input.value.trim().toLowerCase();
  for (const group of groups) {
    const items = Array.from(group.querySelectorAll("[data-link-item]"));
    if (items.length === 0) continue;
    let visible = 0;
    for (const item of items) {
      const hay = item.getAttribute("data-search") || "";
      const match = !q || hay.includes(q);
      item.style.display = match ? "" : "none";
      if (match) visible += 1;
    }
    group.style.display = visible > 0 ? "" : "none";
  }
});
