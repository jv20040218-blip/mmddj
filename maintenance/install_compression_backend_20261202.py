from pathlib import Path
import json,os,re,shutil,subprocess
r=Path(__file__).resolve().parents[1];st=Path('/root/SillyTavern')
dest=st/'data/ark-memory-compression.json'
if not dest.exists():
    u=st/'data/default-user';s=json.loads((u/'settings.json').read_text())
    saved=s['extension_settings']['ST-Amily2-Chat-Optimisation']['hanlinyuan-rag-core']['retrieval']
    assert saved['customApiUrl'].rstrip('/')=='https://api.siliconflow.cn/v1' and saved['apiKey']
    private={'url':saved['customApiUrl'].rstrip('/')+'/chat/completions','model':'deepseek-ai/DeepSeek-V4.1-Flash','key':saved['apiKey']}
    fd=os.open(dest,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as f:json.dump(private,f)
os.chmod(dest,0o600)
plugin=st/'plugins/ark-memory-compression';plugin.mkdir(exist_ok=True)
shutil.copyfile(r/'server-plugins/ark-memory-compression/index.mjs',plugin/'index.mjs')
subprocess.run(['node','--check',str(plugin/'index.mjs')],check=True)
config=st/'config.yaml';text=config.read_text();assert re.search(r'^enableServerPlugins: (true|false)',text,re.M)
config.write_text(re.sub(r'^enableServerPlugins: (true|false)', 'enableServerPlugins: true',text,flags=re.M))
subprocess.run(['python3',str(r/'maintenance/install_memory_editor_20261202.py'),str(st)],check=True)
print('Private compression backend configured; key remains server-side')
subprocess.run(['supervisorctl','restart','SillyTavern:SillyTavern_00'],check=True)
