// Taco Móvil menu app — runs inside the host's sandboxed iframe and talks
// to the host over the MCP Apps bridge (@modelcontextprotocol/ext-apps).
// It never sees the user's access token: every tool call goes through the
// host, which attaches the user's own authorization. Orders land under
// the signed-in user's id, exactly like an agent placing them.
(function () {
  var App = window.__MCP_APP_SDK__.App;
  var app = new App({ name: "Taco Movil Menu", version: "1.0.0" }, {});

  var state = { tacos: [], cart: new Map(), orders: [] };
  var els = {
    menu: document.getElementById("menu"),
    total: document.getElementById("cart-total"),
    items: document.getElementById("cart-items"),
    orderBtn: document.getElementById("place-order"),
    status: document.getElementById("status"),
    orders: document.getElementById("orders"),
  };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) { return "$" + n.toFixed(2); }
  function setStatus(msg, isErr) {
    els.status.textContent = msg || "";
    els.status.className = "status" + (isErr ? " err" : "");
  }

  function renderMenu() {
    if (!state.tacos.length) {
      els.menu.innerHTML = '<p class="empty">The menu is empty right now.</p>';
      return;
    }
    els.menu.innerHTML = state.tacos.map(function (t) {
      var qty = state.cart.get(t.id) || 0;
      var heat = [0, 1, 2].map(function (i) {
        return '<i class="' + (i < t.heat ? "on" : "") + '"></i>';
      }).join("");
      return (
        '<article class="taco">' +
          '<div class="art" style="background: linear-gradient(120deg, hsl(' + t.hue + ' 85% 62%), hsl(' + ((t.hue + 40) % 360) + ' 80% 45%))"></div>' +
          '<div class="body">' +
            "<h3>" + esc(t.name) + "</h3>" +
            "<p>" + esc(t.description) + "</p>" +
            '<div class="meta"><span class="price">' + money(t.price) + "</span>" +
              '<span class="heat" title="Heat ' + t.heat + '/3">' + heat + "</span>" +
              (t.veggie ? '<span class="badge">veggie</span>' : "") +
            "</div>" +
            '<div class="row"><span class="badge">' + esc(t.id) + '</span>' +
              '<span class="stepper">' +
                '<button data-dec="' + esc(t.id) + '" aria-label="Remove one">&minus;</button>' +
                "<b>" + qty + "</b>" +
                '<button data-inc="' + esc(t.id) + '" aria-label="Add one">+</button>' +
              "</span>" +
            "</div>" +
          "</div>" +
        "</article>"
      );
    }).join("");
    renderCart();
  }

  function cartEntries() {
    return Array.from(state.cart.entries()).map(function ([id, qty]) {
      var t = state.tacos.find(function (x) { return x.id === id; });
      return { taco: t, qty: qty };
    }).filter(function (e) { return e.taco; });
  }

  function renderCart() {
    var entries = cartEntries();
    var total = entries.reduce(function (s, e) { return s + e.taco.price * e.qty; }, 0);
    var count = entries.reduce(function (s, e) { return s + e.qty; }, 0);
    els.total.textContent = money(total);
    els.items.textContent = count === 0
      ? "Your tray is empty"
      : entries.map(function (e) { return e.qty + "× " + e.taco.name; }).join(", ");
    els.orderBtn.disabled = count === 0;
  }

  function renderOrders() {
    if (!state.orders.length) {
      els.orders.innerHTML = '<p class="empty">No orders yet.</p>';
      return;
    }
    els.orders.innerHTML = state.orders.map(function (o) {
      var items = o.items.map(function (i) { return i.qty + "× " + i.name; }).join(", ");
      return (
        '<div class="order"><span><span class="id">' + esc(o.id) + "</span> — " + esc(items) + "</span>" +
        "<b>" + money(o.total) + "</b></div>"
      );
    }).join("");
  }

  function applyResult(result) {
    if (!result || result.isError) {
      var text = result && result.content && result.content[0] && result.content[0].text;
      setStatus(text || "Something went wrong.", true);
      return;
    }
    var sc = result.structuredContent;
    if (!sc) return;
    if (sc.tacos) { state.tacos = sc.tacos; renderMenu(); }
    if (sc.orders) { state.orders = sc.orders; renderOrders(); }
    if (sc.order) {
      setStatus("Order " + sc.order.id + " placed — " + money(sc.order.total) + ". The truck fires up the plancha.");
      state.cart.clear();
      renderMenu();
      refreshOrders();
    }
  }

  function callTool(name, args) {
    return app.callServerTool({ name: name, arguments: args || {} }).then(applyResult).catch(function (e) {
      setStatus("Tool call failed: " + (e && e.message ? e.message : e), true);
    });
  }

  function refreshOrders() { return callTool("list_orders", {}); }

  // The host pushes the result of the tool call that opened this app
  // (list_tacos) — that is the normal path, no extra call needed.
  app.ontoolresult = applyResult;
  app.onerror = function (e) { setStatus("App error: " + (e && e.message ? e.message : e), true); };

  els.menu.addEventListener("click", function (ev) {
    var inc = ev.target.getAttribute && ev.target.getAttribute("data-inc");
    var dec = ev.target.getAttribute && ev.target.getAttribute("data-dec");
    var id = inc || dec;
    if (!id) return;
    var qty = state.cart.get(id) || 0;
    qty = Math.max(0, Math.min(20, qty + (inc ? 1 : -1)));
    if (qty === 0) state.cart.delete(id); else state.cart.set(id, qty);
    renderMenu();
  });

  els.orderBtn.addEventListener("click", function () {
    var items = cartEntries().map(function (e) { return { tacoId: e.taco.id, qty: e.qty }; });
    if (!items.length) return;
    els.orderBtn.disabled = true;
    setStatus("Sending your order to the truck…");
    callTool("place_order", { items: items }).then(function () { renderCart(); });
  });

  app.connect().then(function () {
    var ctx = app.getHostContext && app.getHostContext();
    if (ctx && ctx.theme === "dark") document.documentElement.setAttribute("data-theme", "dark");
    // If the host did not open us with a tool result, load the menu and
    // the caller's orders ourselves — same tools, same identity.
    if (!state.tacos.length) callTool("list_tacos", {});
    refreshOrders();
  }).catch(function (e) {
    setStatus("Could not connect to the host: " + (e && e.message ? e.message : e), true);
  });
})();
