# Prepares a Cloudflare Workers static-assets deploy of dist/ into .deploy/ (gitignored): manifest, base64 payloads,
# the upload-session request JS for the Cloudflare API tool, and the bundled worker module.
import hashlib, base64, os, json, sys, subprocess
SALT = sys.argv[1] if len(sys.argv) > 1 else ''
root = 'dist'; out = '.deploy'; os.makedirs(out + '/b64', exist_ok=True)
MIME = {'html': 'text/html', 'js': 'application/javascript', 'css': 'text/css', 'png': 'image/png', 'svg': 'image/svg+xml', 'wasm': 'application/wasm', 'txt': 'text/plain', 'json': 'application/json'}
man, types = {}, {}
for f in sorted(os.path.relpath(os.path.join(dp, n), root) for dp, _, ns in os.walk(root) for n in ns):
    d = open(os.path.join(root, f), 'rb').read(); b = base64.b64encode(d); ext = f.rsplit('.', 1)[-1]
    h = hashlib.sha256(b + ext.encode() + SALT.encode()).hexdigest()[:32]
    man['/' + f] = {'hash': h, 'size': len(d)}; types[h] = MIME.get(ext, 'application/octet-stream'); open(f'{out}/b64/{h}', 'wb').write(b)
json.dump(man, open(out + '/manifest.json', 'w')); json.dump(types, open(out + '/types.json', 'w'))
open(out + '/session.js', 'w').write("async () => {\n  const manifest = %s;\n  const r = await cloudflare.request({method:'POST', path:`/accounts/${accountId}/workers/scripts/footfit/assets-upload-session`, body:{manifest}});\n  return r.result;\n}" % json.dumps(man))
subprocess.run(['npx', 'esbuild', 'worker/index.js', '--bundle', '--format=esm', '--outfile=' + out + '/worker.js', '--log-level=warning'], check=True)
print('ok', len(man), 'files')
