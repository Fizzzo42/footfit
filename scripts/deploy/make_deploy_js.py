# usage: python3 scripts/deploy/make_deploy_js.py <completion-jwt>  -> .deploy/deploy.js (Cloudflare API tool code)
import json, sys
code = open('.deploy/worker.js').read(); jwt = sys.argv[1]
meta = {"main_module": "worker.js", "compatibility_date": "2026-10-24", "bindings": [{"type": "assets", "name": "ASSETS"}], "assets": {"jwt": jwt, "config": {"html_handling": "auto-trailing-slash", "not_found_handling": "single-page-application", "run_worker_first": True}}, "observability": {"enabled": False}}
js = """async () => {
  const code = %s;
  const metadata = %s;
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('worker.js', new Blob([code], { type: 'application/javascript+module' }), 'worker.js');
  const r = await cloudflare.request({ method: 'PUT', path: `/accounts/${accountId}/workers/scripts/footfit`, body: form });
  const s = await cloudflare.request({ method: 'POST', path: `/accounts/${accountId}/workers/scripts/footfit/subdomain`, body: { enabled: true, previews_enabled: false } });
  return { deploy: { success: r.success, errors: r.errors, id: r.result && r.result.id, has_assets: r.result && r.result.has_assets }, subdomain: s.result };
}""" % (json.dumps(code), json.dumps(meta))
open('.deploy/deploy.js', 'w').write(js); print('ok')
