/** The page of the made-up app the agents work on. */
export const reportsPage = (
  button = "Last 30 days",
): string => `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.4 system-ui,sans-serif;background:#f1f5f9;color:#0f172a}
header{display:flex;flex-wrap:wrap;gap:8px 20px;padding:14px 20px;background:#fff;border-bottom:1px solid #e2e8f0}
header b{font-size:15px}header a{color:#64748b}main{padding:20px;display:grid;gap:16px}h1{font-size:20px;margin:0}
button{justify-self:start;border:0;border-radius:8px;background:#2563eb;color:#fff;font:600 14px system-ui;padding:10px 16px}
.row{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px}.card small{color:#64748b}.card div{font-size:22px;font-weight:650}
.chart{display:flex;align-items:end;gap:8px;height:150px}.chart i{flex:1;background:#93c5fd;border-radius:4px 4px 0 0}
</style></head><body><header><b>Acme</b><a>Overview</a><a>Reports</a><a>Invoices</a></header><main>
<h1>Reports</h1><button id="range">${button}</button>
<section class="row"><div class="card" id="revenue"><small>Revenue</small><div>$48,210</div></div><div class="card" id="orders"><small>Orders</small><div>1,204</div></div><div class="card"><small>Refunds</small><div>12</div></div></section>
<section class="card"><small>Revenue by day</small><p class="chart"><i style="height:30%"></i><i style="height:46%"></i><i style="height:38%"></i><i style="height:65%"></i><i style="height:84%"></i><i style="height:78%"></i><i style="height:98%"></i></p></section>
</main></body></html>`
