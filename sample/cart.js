const products = [
  { name: "Hiking pack", price: 80, color: "#bb7951", icon: "◩" },
  { name: "Trail bottle", price: 24, color: "#44786c", icon: "◉" },
  { name: "Pocket compass", price: 36, color: "#686c86", icon: "✧" }
];
let cart = products.slice();

function calculateTotal() {
  return products.reduce((sum, item) => sum + item.price, 0);
}

function matchesSearch(item, query) {
  return item.name.includes(query);
}

function sortByPrice() {
  cart.sort((a, b) => b.price - a.price);
  render();
}

function removeItem(name) {
  cart = cart.filter(item => item.name !== name);
  render();
}

function render() {
  const query = document.querySelector("#search").value;
  const list = document.querySelector("#list");
  list.replaceChildren();
  for (const item of cart.filter(entry => matchesSearch(entry, query))) {
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = '<div class="swatch" style="--swatch:' + item.color + '">' + item.icon +
      '</div><b>' + item.name + '<small>Field essentials</small></b><span>$' +
      item.price + '</span><button>Remove</button>';
    row.querySelector("button").onclick = () => removeItem(item.name);
    list.appendChild(row);
  }
  if (!list.children.length) list.textContent = "No matching items";
  document.querySelector("#total").textContent = "$" + calculateTotal();
}

document.querySelector("#search").oninput = render;
document.querySelector("#sort").onclick = sortByPrice;
render();
