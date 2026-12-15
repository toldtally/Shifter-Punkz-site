/* Support page: the Supporters list as { name, tier } (tier 500 / 250 / 50; only people who gave ฿50+ and chose to be named).
   Read through the public_supporters() database function; the table itself is closed to the browser. */
(function () {
  var URL_ = 'https://iarvmztizrcerxwjtazz.supabase.co';
  var KEY = 'sb_publishable_uX6i9rP2wu9XWbVBroleig_apPC_-PG';
  window.SPSupporters = {
    load: function () {
      return fetch(URL_ + '/rest/v1/rpc/public_supporters', {
        method: 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: '{}'
      }).then(function (r) { return r.ok ? r.json() : []; })
        .then(function (rows) { return (rows || []).filter(function (x) { return x && x.name; }).map(function (x) { return { name: String(x.name), tier: Number(x.tier) || 50 }; }); })
        .catch(function () { return []; });
    }
  };
})();
