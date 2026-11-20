# usage: python3 scripts/deploy/make_deploy_js.py <completion-jwt>  -> .deploy/deploy.js (Cloudflare API tool code)
import json, sys
code = open('.deploy/worker.js').read(); jwt = sys.argv[1]
meta = {"main_module": "worker.js", "compatibility_date": "2026-10-24", "bindings": [{"type": "assets", "name": "ASSETS"}], "assets": {"jwt": jwt, "config": {"html_handling": "auto-trailing-slash", "not_found_handling": "single-page-application"}}}
js = """async () => {
  const code = %s;
  const metadata = %s;
  const b = `----ff${Date.now()}`;
  const body = [`--${b}`, 'Content-Disposition: form-data; name="metadata"', 'Content-Type: application/json', '', JSON.stringify(metadata),
    `--${b}`, 'Content-Disposition: form-data; name="worker.js"; filename="worker.js"', 'Content-Type: application/javascript+module', '', code, `--${b}--`, ''].join("\\r\\n");
  const r = await cloudflare.request({method:'PUT', path:`/accounts/${accountId}/workers/scripts/footfit`, body, contentType:`multipart/form-data; boundary=${b}`, rawBody:true});
  const s = await cloudflare.request({method:'POST', path:`/accounts/${accountId}/workers/scripts/footfit/subdomain`, body:{enabled:true, previews_enabled:false}});
  return {deploy: {success:r.success, errors:r.errors, id:r.result && r.result.id, has_assets:r.result && r.result.has_assets}, subdomain: s.result};
}""" % (json.dumps(code), json.dumps(meta))
open('.deploy/deploy.js', 'w').write(js); print('ok')
