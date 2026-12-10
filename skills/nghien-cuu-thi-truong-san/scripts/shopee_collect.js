// shopee_collect.js – dán vào browser_js trong tab shopee.vn đã đăng nhập (Trình duyệt SIMI).
// Thu thập số bán từng sản phẩm qua /api/v4/item/get, chạy chậm, tự dừng khi bị chặn, lưu tiến độ vào localStorage.

window.shopeeItemIdsOnPage = function (shopid) {
  const ids = new Set();
  for (const a of document.querySelectorAll('a[href*="-i."]')) {
    const m = a.href.match(/-i\.(\d+)\.(\d+)/);
    if (m && (!shopid || m[1] === String(shopid))) ids.add(m[2]);
  }
  return [...ids];
};

window.shopeeDump = function (shopid) {
  return JSON.parse(localStorage.getItem('shopee_collect_' + shopid) || '{}');
};

window.shopeeCollect = async function ({ shopid, itemIds, limit = 40, minDelay = 4000, maxDelay = 7000 } = {}) {
  if (!shopid) throw new Error('Thiếu shopid');
  const key = 'shopee_collect_' + shopid;
  const store = JSON.parse(localStorage.getItem(key) || '{}');
  const ids = (itemIds && itemIds.length ? itemIds.map(String) : window.shopeeItemIdsOnPage(shopid));
  const todo = ids.filter(id => !store[id]).slice(0, limit);
  let stop = null, done = 0;
  for (const id of todo) {
    let j;
    try {
      const r = await fetch('/api/v4/item/get?itemid=' + id + '&shopid=' + shopid, {
        credentials: 'include',
        headers: { 'x-api-source': 'pc', 'x-shopee-language': 'vi', 'x-requested-with': 'XMLHttpRequest' }
      });
      j = await r.json();
      if (!j || !j.data) { stop = (j && j.error) || ('HTTP ' + r.status); break; }
    } catch (e) { stop = 'Lỗi mạng/parse: ' + e.message; break; }
    const d = j.data, rt = d.item_rating || {};
    store[id] = {
      itemid: id,
      name: d.name,
      historical_sold: d.historical_sold,
      sold_30d: d.sold,
      price_min: d.price_min / 1e5,
      price_max: d.price_max / 1e5,
      rating_count: rt.rating_count ? rt.rating_count[0] : 0,
      rating_star: rt.rating_star ? +rt.rating_star.toFixed(2) : 0,
      stock: d.stock,
      revenue_30d_min: d.sold * d.price_min / 1e5,
      fetched_at: new Date().toISOString()
    };
    localStorage.setItem(key, JSON.stringify(store));
    done++;
    await new Promise(s => setTimeout(s, minDelay + Math.random() * (maxDelay - minDelay)));
  }
  const rows = Object.values(store).sort((a, b) => b.revenue_30d_min - a.revenue_30d_min);
  const sum = f => rows.reduce((s, x) => s + (x[f] || 0), 0);
  return {
    shopid, done, have: rows.length, totalOnPage: ids.length,
    remaining: ids.filter(id => !store[id]).length,
    stop: stop ? (stop === 90309999 ? '90309999 – bị chặn, nhờ sếp qua captcha rồi chạy lại' : stop) : null,
    total: { historical_sold: sum('historical_sold'), sold_30d: sum('sold_30d'), revenue_30d_min: sum('revenue_30d_min') },
    rows
  };
};

'shopee_collect.js đã nạp: shopeeCollect({shopid}), shopeeDump(shopid), shopeeItemIdsOnPage(shopid)';
