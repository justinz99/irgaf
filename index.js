const CONFIG = {
  shopify: {
    domain: "frolicker.myshopify.com",
    storefrontAccessToken: "ce97779144a2f4d1c7caea16f31e5492", 
    apiVersion: "2026-07",
  },
};

const TRACKS = [
  // tracklist for the Library tab
  ["dear distant lover"],
  ["the coast interlude"],
  ["gaf."],
  ["pretty funny"],
  ["vienna interlude"],
  ["vienna pt.2 (lil b)"],
  ["brown butter scones"],
  ["crossfaded at rick rubins (bonus track)"],
];

const ITEMS = [];
const CAT_ORDER = ["digital", "vinyl", "cd", "merch"];

const FACETS = [
  {
    key: "cat",
    title: "Type",
    opts: [
      ["all", "All"],
      ["digital", "Digital"],
      ["vinyl", "Vinyl"],
      ["cd", "CD"],
      ["merch", "Merch"],
    ],
  },
  {
    key: "price",
    title: "Price",
    opts: [
      ["all", "All"],
      ["pwyw", "Priceless"],
      ["o25", "$25 and up"],
    ],
  },
  {
    key: "ship",
    title: "Delivery",
    opts: [
      ["all", "All"],
      ["instant", "Instant download"],
      ["ships", "Ships to you"],
    ],
  },
];

/* ================================= */

const $ = (s) => document.querySelector(s);
const money = (n, currency = "USD") =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  }).format(Number(n));
const moneyWhole = (n, currency = "USD") =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Number(n));
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
function playSfx(file) {
  const backgroundMusic = $("#backgroundMusic");
  if (backgroundMusic.paused) {
    backgroundMusic.play().catch((error) => {
      console.error("Could not play background music: assets/bg_msx.mp3", error);
    });
  }

  const audio = new Audio(`assets/${file}`);
  return new Promise((resolve) => {
    audio.addEventListener("ended", () => resolve(true), { once: true });
    audio.addEventListener(
      "error",
      () => {
        console.error(`Could not play audio: assets/${file}`);
        resolve(false);
      },
      { once: true },
    );
    audio.play().catch((error) => {
      console.error(`Could not play audio: assets/${file}`, error);
      resolve(false);
    });
  });
}
// Browsers block autoplay until a gesture, so retry on the first interaction
function startMusicOnFirstGesture() {
  const events = ["pointerdown", "keydown", "touchstart"];
  const start = () => {
    const music = $("#backgroundMusic");
    if (!music.paused) return cleanup();
    music.play().then(cleanup, () => {});
  };
  const cleanup = () =>
    events.forEach((e) => document.removeEventListener(e, start, true));
  events.forEach((e) => document.addEventListener(e, start, true));
}
startMusicOnFirstGesture();

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const state = {
  cat: "all",
  price: "all",
  ship: "all",
  sel: null,
  cart: [],
  csel: null,
  loading: true,
  loadError: "",
  libraryUnlocked: false,
};

async function storefrontRequest(query, variables = {}) {
  const { domain, storefrontAccessToken, apiVersion } = CONFIG.shopify;
  const host = domain.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!host || !storefrontAccessToken) {
    throw new Error(
      "Set the Shopify store domain and public Storefront API token in index.js.",
    );
  }
  if (host.includes("/") || host.includes("@")) {
    throw new Error("Shopify domain must be a hostname, without a path.");
  }

  const response = await fetch(
    `https://${host}/api/${apiVersion}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Storefront-Access-Token": storefrontAccessToken,
      },
      body: JSON.stringify({ query, variables }),
    },
  );
  const result = await response.json();
  if (!response.ok) throw new Error(`Shopify request failed (${response.status}).`);
  if (result.errors?.length) {
    throw new Error(result.errors.map((error) => error.message).join(" "));
  }
//   console.log(result.data);
  return result.data;
}

async function loadProducts() {
  const query = `query Products($after: String) {
    products(first: 100, after: $after) {
      edges {
        node {
          id handle title description productType tags
          featuredImage { url }
          metafields(identifiers: [
            { namespace: "custom", key: "size" }
            { namespace: "custom", key: "speed" }
            { namespace: "custom", key: "bitrate" }
          ]) { key value }
          variants(first: 100) {
            edges {
              node {
                id title availableForSale
                quantityAvailable
                price { amount currencyCode }
              }
            }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`;

  try {
    const products = [];
    let after = null;
    let hasNextPage;
    do {
      const data = await storefrontRequest(query, { after });
      const connection = data.products;
      products.push(...connection.edges.map(({ node }) => node));
      hasNextPage = connection.pageInfo.hasNextPage;
      after = connection.pageInfo.endCursor;
    } while (hasNextPage);

    ITEMS.splice(
      0,
      ITEMS.length,
      ...products.map((product) => {
        const metafields = Object.fromEntries(
          (product.metafields || [])
            .filter(Boolean)
            .map(({ key, value }) => [key, value]),
        );
        const hints = [product.productType, ...product.tags]
          .join(" ")
          .toLowerCase();
        const cat = /\b(vinyl|record|lp)\b/.test(hints)
          ? "vinyl"
          : /\b(cd)\b/.test(hints)
            ? "cd"
            : /\b(digital|download|mp3|album)\b/.test(hints)
              ? "digital"
              : "merch";
        const qualityTag = product.tags.find(
          (tag) => tag === "4" || tag === "5",
        );
        const variants = product.variants.edges.map(({ node }) => ({
          id: node.id,
          title: node.title,
          available: node.availableForSale,
          quantityAvailable: node.quantityAvailable,
          price: Number(node.price.amount),
          currencyCode: node.price.currencyCode,
        }));
        const availableVariants = variants.filter((variant) => variant.available);
        const stockQuantity = variants.every(
          (variant) => Number.isInteger(variant.quantityAvailable),
        )
          ? variants.reduce((total, variant) => total + variant.quantityAvailable, 0)
          : null;
        const pricedVariant =
          availableVariants.reduce(
            (lowest, variant) => (variant.price < lowest.price ? variant : lowest),
            availableVariants[0],
          ) || variants[0];
        return {
          id: product.id,
          handle: product.handle,
          cat,
          quality: Number(qualityTag) || 0,
          stockQuantity,
          price: pricedVariant?.price ?? 0,
          currencyCode: pricedVariant?.currencyCode || "USD",
          name: product.title,
          size: metafields.size || "",
          speed: metafields.speed || "",
          bitrate: metafields.bitrate || "",
          desc: product.description || "",
          image: product.featuredImage?.url || "",
          variants,
        };
      }),
    );

    // reverse camo hoodie sorting order, grey before blue
    const camoRank = (item) =>
      /\bgr[ae]y\b.*\bcamo\b|\bcamo\b.*\bgr[ae]y\b/i.test(item.name)
        ? 0
        : /\bblue\b.*\bcamo\b|\bcamo\b.*\bblue\b/i.test(item.name)
          ? 1
          : 0;
    ITEMS.sort(
      (a, b) =>
        CAT_ORDER.indexOf(a.cat) - CAT_ORDER.indexOf(b.cat) ||
        camoRank(a) - camoRank(b),
    );
    state.loadError = "";
  } catch (error) {
    state.loadError = error.message || "Could not load products from Shopify.";
  } finally {
    state.loading = false;
    CONSOLE_LINES[3] = `Found ${ITEMS.length} shared files.`;
    renderAll();
    renderConsole();
  }
}

function matches(item, key, val) {
  if (val === "all") return true;
  if (key === "cat") return item.cat === val;
  if (key === "price") {
    if (val === "pwyw") return item.price === 0;
    if (val === "o25") return item.price >= 25;
  }
  if (key === "ship")
    return (item.cat === "digital" ? "instant" : "ships") === val;
  return true;
}

const visible = () =>
  ITEMS.filter((i) => FACETS.every((f) => matches(i, f.key, state[f.key])));

function qualityHTML(rating) {
  const stars = "\u2605";
  const label = rating ? `${rating} out of 5 stars` : "Not rated";
  return `<span class="quality" role="img" aria-label="${label}">${stars.repeat(rating)}<em>${stars.repeat(5 - rating)}</em></span>`;
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

document
  .querySelectorAll("[data-toast]")
  .forEach((b) =>
    b.addEventListener("click", () => {
      if (b.closest(".win > .titlebar")) void playSfx("err_sfx.mp3");
      toast(b.dataset.toast);
    }),
  );

// The window lives in a hidden tab, so the animation runs on its first display
$(".laylo-window").addEventListener(
  "animationstart",
  () => void playSfx("popup_sfx.mp3"),
  { once: true },
);
$(".laylo-window").addEventListener(
  "animationend",
  (e) => e.currentTarget.classList.remove("pop"),
  { once: true },
);
$("#layloClose").addEventListener("click", () => {
  $(".laylo-window").hidden = true;
});

/* logo refresh */
$("#logo").addEventListener("click", () => location.reload());
$("#logo").addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    location.reload();
  }
});

/* tabs */
document.querySelectorAll(".tab").forEach((tab) =>
  tab.addEventListener("click", () => {
    activateTab(tab.dataset.tab);
    if (tab.dataset.tab === "monitor") tickGraph();
  }),
);

/* facets */
function renderFacets() {
  const box = $("#facets");
  box.innerHTML = "";
  const mbox = $("#mfilters");
  mbox.innerHTML = "";
  FACETS.forEach((f) => {
    const div = document.createElement("div");
    div.className = "facet";
    const ul = f.opts
      .map(([v, l]) => {
        const n =
          v === "all"
            ? ITEMS.length
            : ITEMS.filter((i) => matches(i, f.key, v)).length;
        return `<li><button data-k="${f.key}" data-v="${v}" aria-pressed="${state[f.key] === v}">${esc(l)} (${n})</button></li>`;
      })
      .join("");
    div.innerHTML = `<h3>${f.title}</h3><ul>${ul}</ul>`;
    box.appendChild(div);
    const sel = document.createElement("select");
    sel.setAttribute("aria-label", f.title);
    sel.innerHTML = f.opts
      .map(
        ([v, l]) =>
          `<option value="${v}" ${state[f.key] === v ? "selected" : ""}>${f.title}: ${esc(l)}</option>`,
      )
      .join("");
    sel.addEventListener("change", () => {
      state[f.key] = sel.value;
      state.sel = null;
      renderAll();
    });
    mbox.appendChild(sel);
  });
  box.querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => {
      state[b.dataset.k] = b.dataset.v;
      state.sel = null;
      renderAll();
    }),
  );
}
$("#backBtn").addEventListener("click", () => {
  state.cat = state.price = state.ship = "all";
  state.sel = null;
  renderAll();
});
$("#merchBanner").addEventListener("click", () => {
  state.cat = "merch";
  state.price = state.ship = "all";
  state.sel = null;
  renderAll();
  toast("Showing the merch. No refunds on vibes.");
});

/* results */
function renderRows() {
  const list = visible();
  $("#restabLabel").textContent = `ireallygaf (${list.length})`;
  const rows = $("#rows");
  if (!list.length) {
    const message = state.loading
      ? "Loading products from Shopify..."
      : state.loadError
        ? state.loadError
        : "No products found. Check Shopify product availability and filters.";
    rows.innerHTML = `<div class="empty">${esc(message)}</div>`;
    return;
  }
  rows.innerHTML = list
    .map(
      (i) => `
<div class="row" role="option" tabindex="0" data-id="${i.id}" aria-selected="${state.sel === i.id}">
${qualityHTML(i.quality)}<span class="c-n">${i.cat === "digital" ? "\u221e" : i.stockQuantity ?? "Not tracked"}</span><span class="c-p">${moneyWhole(i.price, i.currencyCode)}</span>
<span class="c-type"><i class="ficon ${["vinyl", "cd", "merch"].includes(i.cat) ? i.cat : ""}" role="img" aria-label="${esc(i.cat)}"></i></span><span class="c-name" title="${esc(i.name)}">${esc(i.name)}</span>
<span class="c-size">${esc(i.size || "-")}</span><span class="c-speed">${esc(i.speed || "-")}</span><span class="c-bitrate">${esc(i.bitrate || "-")}</span>
</div>`,
    )
    .join("");
  rows.querySelectorAll(".row").forEach((r) => {
    r.addEventListener("click", () => select(r.dataset.id));
    r.addEventListener("dblclick", () => openItem(r.dataset.id));
    r.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        select(r.dataset.id);
      }
      if (e.key === "ArrowDown" && r.nextElementSibling) {
        e.preventDefault();
        r.nextElementSibling.focus();
      }
      if (e.key === "ArrowUp" && r.previousElementSibling) {
        e.preventDefault();
        r.previousElementSibling.focus();
      }
    });
  });
}
function select(id) {
  state.sel = id;
  document
    .querySelectorAll(".row")
    .forEach((r) => r.setAttribute("aria-selected", r.dataset.id === id));
  updateActions();
}
function updateActions() {
  ["#bDownload", "#bBrowse", "#bJunk"].forEach(
    (x) => ($(x).disabled = !state.sel),
  );
}
$("#bDownload").addEventListener("click", () => openItem(state.sel));
$("#bBrowse").addEventListener("click", () => {
  const it = ITEMS.find((i) => i.id === state.sel);
  if (!it) return;
  openModal(
    "Product details: " + it.name,
    `<div class="cvrow">${pic(it)}<div><p>${esc(it.desc)}</p></div></div><table class="sum"><tr><td>Type</td><td>${esc(it.cat)}</td></tr></table>
  <div class="btns"><button class="btn" data-close>Close</button><button class="btn go" id="mGo">Add to cart</button></div>`,
    () =>
      $("#mGo").addEventListener("click", () => {
        closeModal();
        openItem(it.id);
      }),
  );
});
$("#bJunk").addEventListener("click", () => {
  void playSfx("err_sfx.mp3");
  toast("Report rejected. This one is good.");
});

/* modal */
let lastFocus = null;
function openModal(title, html, mount) {
  lastFocus = document.activeElement;
  $("#mTitle").textContent = title;
  $("#mBody").innerHTML = html;
  $("#overlay").hidden = false;
  $("#mBody")
    .querySelectorAll("[data-close]")
    .forEach((b) => b.addEventListener("click", closeModal));
  mount && mount();
  const f = $("#mBody").querySelector("input,select,button");
  f && f.focus();
}
function closeModal(allowLockedLibraryDismissal = false) {
  const librarySelected = $('.tab[data-tab="lib"]').getAttribute("aria-selected") === "true";
  if (
    librarySelected &&
    !state.libraryUnlocked &&
    !allowLockedLibraryDismissal
  ) {
    return;
  }
  $("#overlay").hidden = true;
  lastFocus && lastFocus.focus && lastFocus.focus();
}
function cancelLibraryPassword() {
  closeModal(true);
  activateTab("search");
}
$("#mClose").addEventListener("click", () => {
  const librarySelected = $('.tab[data-tab="lib"]').getAttribute("aria-selected") === "true";
  if (librarySelected && !state.libraryUnlocked) {
    cancelLibraryPassword();
    return;
  }
  closeModal();
});
$("#overlay").addEventListener("click", (e) => {
  if (e.target.id === "overlay") closeModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#overlay").hidden) closeModal();
});

function openImagePreview(image) {
  const trigger = image.closest(".zoom-image");
  const preview = document.createElement("div");
  preview.className = "image-preview";
  preview.setAttribute("role", "dialog");
  preview.setAttribute("aria-modal", "true");
  preview.setAttribute("aria-label", image.alt);
  preview.innerHTML = `<button type="button" class="image-preview-close" aria-label="Close image">&times;</button><img src="${esc(image.currentSrc || image.src)}" alt="${esc(image.alt)}">`;
  const close = () => {
    preview.remove();
    trigger.focus();
  };
  preview.addEventListener("click", (event) => {
    if (event.target === preview || event.target.closest(".image-preview-close")) {
      close();
    }
  });
  document.body.appendChild(preview);
  preview.querySelector(".image-preview-close").focus();
}
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape") return;
    const preview = document.querySelector(".image-preview");
    if (!preview) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    preview.remove();
    $("#mBody .zoom-image")?.focus();
  },
  true,
);
$("#mBody").addEventListener("click", (event) => {
  const image = event.target.closest(".zoom-image img");
  if (image) openImagePreview(image);
});

function pic(it) {
  const src =
    it.image ||
    (["digital", "vinyl", "cd"].includes(it.cat) ? CONFIG.cover : "");
  return src
    ? `<button type="button" class="cover zoom-image" aria-label="Enlarge preview of ${esc(it.name)}"><img src="${esc(src)}" alt="Preview of ${esc(it.name)}"></button>`
    : '<div class="cover">preview<br>photo<br>goes here</div>';
}
function openItem(id) {
  const it = ITEMS.find((i) => i.id === id);
  if (!it) return;
  const available = it.variants.filter((variant) => variant.available);
  if (!available.length) {
    toast("This product is currently sold out.");
    return;
  }
  const variant = available[0];
  const isDigital = it.cat === "digital";
  const qtySelect = `<label for="qty">Quantity</label><select id="qty">${[1, 2, 3, 4, 5].map((n) => `<option>${n}</option>`).join("")}</select>`;
  const sizeOrder = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];
  const sizeRank = (v) => {
    const i = sizeOrder.indexOf(v.title);
    return i < 0 ? sizeOrder.length : i;
  };
  const sized = it.cat === "merch" && it.variants.length > 1;
  const sizeVariants = [...it.variants].sort((a, b) => sizeRank(a) - sizeRank(b));
  const sizeSelect = sized
    ? `<label for="size">Size</label><select id="size">${sizeVariants.map((v) => `<option value="${esc(v.id)}" ${v.available ? "" : "disabled"}>${esc(v.title)}${v.available ? "" : " (sold out)"}</option>`).join("")}</select>`
      : "";
  const controls = isDigital
    ? `<label for="amt">Your price</label>
<input type="number" id="amt" min="0" step="1" placeholder="Amount" inputmode="numeric" style="width:110px">
<div class="presets"><button class="btn" type="button" data-p="0">$0</button><button class="btn" type="button" id="moreAmount">More</button></div>
<div class="err" id="err"></div>`
    : `${sizeSelect}${qtySelect}
<p style="margin-top:10px"><b>${money(variant.price, variant.currencyCode)}</b> each. Shipping is calculated at checkout.</p>`;
  openModal(
    "Add to cart: " + it.name,
    `<div class="cvrow">${pic(it)}<div><p>${esc(it.desc)}</p></div></div>
${controls}
<div class="btns"><button class="btn" data-close>Cancel</button><button class="btn go" id="mAdd">Add to cart</button></div>`,
    () => {
      document.querySelectorAll("[data-p]").forEach((b) =>
        b.addEventListener("click", () => {
          $("#amt").value = b.dataset.p;
        }),
      );
      $("#moreAmount")?.addEventListener("click", () => {
        $("#amt").focus();
        $("#amt").select();
      });
      $("#mAdd").addEventListener("click", () => {
        if (isDigital) {
          const enteredAmount = $("#amt").value.trim();
          const amount = Number(enteredAmount);
          if (!enteredAmount || !Number.isInteger(amount) || amount < 0) {
            $("#err").textContent = "Enter a whole number, $0 or more.";
            return;
          }
          addToCart(it, {
            merchandiseId: variant.id,
            price: amount,
            currencyCode: variant.currencyCode,
            opt: `Pay $${amount}`,
            qty: 1,
            attributes: [{ key: "_pwyw_price", value: amount.toFixed(2) }],
          });
        } else {
          const chosen = sized
            ? it.variants.find((v) => v.id === $("#size").value)
            : variant;
          addToCart(it, {
            merchandiseId: chosen.id,
            price: chosen.price,
            currencyCode: chosen.currencyCode,
            opt: sized ? chosen.title : "",
            qty: +$("#qty").value,
          });
        }
        closeModal();
      });
    },
  );
}

/* cart */
function addToCart(
  it,
  { merchandiseId, price, currencyCode, opt, qty, attributes = [] },
) {
  const key = `${merchandiseId}|${opt}`;
  const ex = state.cart.find((c) => c.key === key);
  if (ex) {
    ex.price = price;
    ex.qty = it.cat === "digital" ? 1 : Math.min(ex.qty + qty, 10);
  } else
    state.cart.push({
      key,
      id: it.id,
      name: it.name,
      merchandiseId,
      price,
      currencyCode,
      qty,
      opt,
      attributes,
    });
  renderCart();
  toast("Added to cart. Continue to Shopify checkout when you\u2019re ready.");
}
const cartTotal = () => state.cart.reduce((s, c) => s + c.price * c.qty, 0);
function renderCart() {
  const n = state.cart.length,
    total = cartTotal();
  const currencyCode = state.cart[0]?.currencyCode || "USD";
  $("#dlCount").textContent = "Cart" + (n ? ` (${n})` : "");
  $("#dlTotal").textContent = n ? "Total: " + money(total, currencyCode) : "";
  $("#nCart").textContent = n;
  $("#checkoutBtn").disabled = !n;
  $("#clearBtn").disabled = !n;
  $("#cancelBtn").disabled = !state.cart.some((c) => c.key === state.csel);
  const body = $("#dlBody");
  if (!n) {
    body.innerHTML =
      '<div class="dlempty">Your cart is empty. Select a product above to get started.</div>';
    return;
  }
  body.innerHTML = state.cart
    .map(
      (c) => `
<div class="dlr" data-k="${esc(c.key)}" aria-selected="${c.key === state.csel}">
<span title="${esc(c.name)}">${esc(c.name)}</span><span>${esc(c.opt || "-")}</span>
<span>${c.qty}</span><span>${money(c.price * c.qty, c.currencyCode)}</span>
</div>`,
    )
    .join("");
  body.querySelectorAll(".dlr").forEach((r) =>
    r.addEventListener("click", () => {
      state.csel = r.dataset.k;
      renderCart();
    }),
  );
}
$("#cancelBtn").addEventListener("click", () => {
  state.cart = state.cart.filter((c) => c.key !== state.csel);
  state.csel = null;
  renderCart();
  void playSfx("cancel_sfx.mp3");
});
$("#clearBtn").addEventListener("click", () => {
  state.cart = [];
  renderCart();
});
$("#checkoutBtn").addEventListener("click", (e) =>
  startCheckout(e.currentTarget),
);

async function startCheckout(button) {
  button.disabled = true;
  const checkoutSound = playSfx("checkout_sfx.mp3");
  try {
    const data = await storefrontRequest(
      `mutation CreateCart($input: CartInput!) {
        cartCreate(input: $input) {
          cart { checkoutUrl }
          userErrors { field message }
        }
      }`,
      {
        input: {
          lines: state.cart.map((item) => ({
            merchandiseId: item.merchandiseId,
            quantity: item.qty,
            attributes: item.attributes,
          })),
        },
      },
    );
    const result = data.cartCreate;
    if (result.userErrors.length) {
      throw new Error(result.userErrors.map((error) => error.message).join(" "));
    }
    if (!result.cart?.checkoutUrl) {
      throw new Error("Shopify did not return a checkout URL.");
    }
    await checkoutSound;
    window.location.assign(result.cart.checkoutUrl);
  } catch (error) {
    toast(error.message || "Could not start Shopify checkout.");
  } finally {
    button.disabled = !state.cart.length;
  }
}

/* library / console / monitor */
function renderLibrary() {
  $("#libTitle").textContent = `“Library: gaf the film.mov [dir. by daniyel]”`;
  $("#libraryVideo").innerHTML = `
    <div style="width: 100%; max-width: 560px; aspect-ratio: 16 / 9;">
      <iframe
        width="560"
        height="315"
        src="https://www.youtube.com/embed/buZ_cKKsKmM?si=oazlPdx1S4ZIEzss"
        title="YouTube video player"
        frameborder="0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        referrerpolicy="strict-origin-when-cross-origin"
        allowfullscreen
        style="width: 100%; height: 100%;"
      ></iframe>
    </div>`;
}
const CONSOLE_LINES = [
  "gaf core v1.0.0 starting...",
  "Connecting to ireallygaf.com...",
  "Connection established.",
  `Found ${ITEMS.length} shared files.`,
  { plain: "" },
  { plain: "DANIYEL HAS MADE A RECORD." },
  { plain: "" },
  { plain: "FOR NOW, IT IS ONLY AVAILABLE HERE." },
  { plain: "" },
  { plain: "YOU CAN OWN IT IN THESE FORMATS:\nDIGITAL DOWNLOAD, CD." },
  { plain: "" },
  { plain: "WHILE SUPPLIES LAST." },
  { plain: "" },
  "WARNING: The copyright holder has approved this sharing.",
  "WARNING: The copyright holder is daniyel.",
  { plain: "" },
  { plain: "> CONTINUE_" },
];

const CONSOLE_WORD_COLORS = {
  DANIYEL: "#5aa6d6",
  HAS: "#a4dde6",
  MADE: "#b8c4c9",
  A: "#4f9fd6",
  "RECORD.": "#c7f2f4",
  FOR: "#8eaab3",
  "NOW,": "#6fb8e0",
  IT: "#d5dde0",
  IS: "#3f8fc9",
  ONLY: "#9fd3e6",
  AVAILABLE: "#a4dde6",
  "HERE.": "#9aa7ae",
  YOU: "#7fc4e8",
  CAN: "#c9d1d4",
  OWN: "#5aa6d6",
  IN: "#b8c4c9",
  THESE: "#4f9fd6",
  "FORMATS:": "#c7f2f4",
  DIGITAL: "#8eaab3",
  "DOWNLOAD,": "#6fb8e0",
  "VINYL,": "#d5dde0",
  "CD.": "#3f8fc9",
  WHILE: "#9aa7ae",
  SUPPLIES: "#a4dde6",
  "LAST.": "#9fd3e6",
};


const consoleHTML = (count = CONSOLE_LINES.length) => {
  let stamp = 0;
  return CONSOLE_LINES.slice(0, count)
    .map((line) => {
      const text =
        typeof line === "object"
          ? line.plain
          : `[09:00:${String(stamp++).padStart(2, "0")}] ${line}`;
      return text
        .split(/(\s+)/)
        .map((word) =>
          CONSOLE_WORD_COLORS[word]
            ? `<span style="color: ${CONSOLE_WORD_COLORS[word]}">${esc(word)}</span>`
            : esc(word),
        )
        .join("");
    })
    .join("\n");
};
function renderConsole() {
  $("#con").innerHTML = consoleHTML();
}

function openLibraryPasswordPrompt() {
  openModal(
    "Library Password",
    `<form id="libraryPasswordForm">
      <p>Enter the password to open the Library.</p>
      <input id="libraryPassword" type="password" autocomplete="current-password"
        aria-label="Library password" style="width: 180px;" />
      <p id="libraryPasswordError" style="color: #b00000; min-height: 15px;"></p>
      <div style="text-align: right;">
        <button class="btn" id="libraryPasswordCancel" type="button">Cancel</button>
        <button class="btn" type="submit">Unlock</button>
      </div>
    </form>`,
    () => {
      $("#libraryPasswordCancel").addEventListener("click", () => {
        cancelLibraryPassword();
      });
      $("#libraryPasswordForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const input = $("#libraryPassword");
        if (input.value === "1234") {
          state.libraryUnlocked = true;
          closeModal();
          return;
        }
        $("#libraryPasswordError").textContent = "Incorrect password.";
        input.select();
      });
    },
  );
}

function activateTab(tabName) {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.setAttribute("aria-selected", tab.dataset.tab === tabName);
  });
  document.querySelectorAll(".panel").forEach((panel) => {
    panel.hidden = panel.id !== `panel-${tabName}`;
  });
  if (tabName === "lib" && !state.libraryUnlocked) {
    openLibraryPasswordPrompt();
  }
}

function animateConsoleIntro() {
  const con = $("#con");
  con.textContent = "";
  activateTab("console");

  CONSOLE_LINES.forEach((line, index) => {
    setTimeout(() => {
      con.innerHTML = consoleHTML(index + 1);
    }, index * 220);
  });

  setTimeout(() => activateTab("search"), 6500);
}
const gbars = [];
for (let i = 0; i < 48; i++) gbars.push(Math.random() * 60 + 10);
function tickGraph() {
  const g = $("#graph");
  g.innerHTML = gbars.map((h) => `<i style="height:${h}%"></i>`).join("");
}
setInterval(() => {
  if ($("#panel-monitor").hidden || reduce) return;
  gbars.shift();
  gbars.push(Math.random() * 85 + 10);
  tickGraph();
  $("#sPeers").textContent = 60 + Math.floor(Math.random() * 20);
}, 800);

function tickSpeeds() {
  $("#dnSpeed").textContent = Math.floor(Math.random() * 900 + 100);
  $("#upSpeed").textContent = Math.floor(Math.random() * 300 + 20);
}
tickSpeeds();
setInterval(tickSpeeds, 800);

function renderAll() {
  renderFacets();
  renderRows();
  updateActions();
}

renderAll();
renderCart();
renderLibrary();
animateConsoleIntro();
tickGraph();
loadProducts();

/* click sound */
const CLICK_SRC = "assets/click_sfx.mp3";

let actx = null,
  clickBuf = null,
  loadP = null,
  soundOn = true,
  lastClick = 0;
function loadClick() {
  if (loadP) return loadP;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return (loadP = Promise.resolve());
  try {
    actx = new AC();
  } catch (e) {
    return (loadP = Promise.resolve());
  }
  loadP = fetch(CLICK_SRC)
    .then((r) => r.arrayBuffer())
    .then(
      (buf) =>
        new Promise((res) =>
          actx.decodeAudioData(
            buf,
            (b) => {
              clickBuf = b;
              res();
            },
            () => res(),
          ),
        ),
    )
    .catch(() => {});
  return loadP;
}
function playClick() {
  if (!soundOn || !clickBuf || !actx) return;
  const t = performance.now();
  if (t - lastClick < 40) return;
  lastClick = t;
  if (actx.state === "suspended") actx.resume();
  const src = actx.createBufferSource(),
    g = actx.createGain();
  g.gain.value = 0.8;
  src.buffer = clickBuf;
  src.connect(g);
  g.connect(actx.destination);
  src.start();
}
document.addEventListener(
  "pointerdown",
  () => {
    loadClick();
    if (actx && actx.state === "suspended") actx.resume();
  },
  true,
);
document.addEventListener(
  "click",
  (e) => {
    const el = e.target.closest("button,.row,.dlr,select,[data-toast]");
    if (!el || el.disabled || el.id === "sndBtn") return;
    loadClick().then(playClick);
  },
  true,
);
$("#sndBtn").addEventListener("click", (e) => {
  soundOn = !soundOn;
  const b = e.currentTarget;
  b.setAttribute("aria-pressed", soundOn);
  b.setAttribute("aria-label", soundOn ? "Sound on" : "Sound off");
  b.style.opacity = soundOn ? 1 : 0.45;
  b.style.textDecoration = soundOn ? "none" : "line-through";
  if (soundOn) loadClick().then(playClick);
});
