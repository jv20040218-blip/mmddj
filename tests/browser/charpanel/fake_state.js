/* Fake manager for the character-panel browser gate.
 * Implements the same surface the panel uses and counts every book write, so the test
 * can prove that selecting a form writes nothing and applying writes exactly once. */
(function () {
  const NAMES = ['塔露拉', '阿米娅', '凯尔希', '陈', 'W', '霜星', '爱国者', '阿丽娜', '特蕾西娅'];
  const FORMS = {
    '塔露拉': ['斗士', '黑蛇', '新整合运动'],
    '阿米娅': ['本格', '近卫', '医疗'],
    '凯尔希': ['本格', '巴别塔'],
    default: ['本格', '异格']
  };
  const svg = (label, color) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="148" height="220"><rect width="148" height="220" fill="' + color + '"/>' +
    '<text x="74" y="110" font-size="20" text-anchor="middle" fill="#dff">' + label + '</text></svg>');

  const actors = NAMES.map((name, i) => {
    const forms = (FORMS[name] || FORMS.default).map((label, k) => ({ id: 'entry_' + i + '_' + k, label }));
    return {
      name, actor_id: 'char_' + i, character_id: 'char_' + i, aliases: [name, name + '（异格）'],
      current_form: forms[0].label, default_form: forms[0].label,
      influence: i === 7 ? '已有动态档案/独立条目' : '普通',
      manual_locked: i === 4,
      forms,
      entries: forms.map(f => ({ id: f.id, label: f.label, kind: 'form', enabled: f.label === forms[0].label }))
        .concat([{ id: 'chapter_' + i, label: '[剧情·第八章] ' + name, kind: 'chapter', enabled: i === 0 }]),
      in_story: i < 3,
      pending: false
    };
  });

  const state = {
    writes: 0,
    snapshots: [],
    lastError: null,
    listCharacters() { return { ok: true, characters: JSON.parse(JSON.stringify(actors)) }; },
    currentSave() { return { ok: true, key: 'ark.png::测试聊天', mode: 'clone', save: { currentChapter: '第八章', snapshots: state.snapshots.slice() } }; },
    async snapshot(reason) {
      const rec = { id: 'snap_' + (state.snapshots.length + 1), label: reason };
      state.snapshots.push(rec);
      return rec;
    },
    async selectForm(name, id) {
      if (state.lastError) { const e = state.lastError; state.lastError = null; throw new Error(e); }
      const actor = actors.find(a => a.name === name);
      const form = (actor.forms || []).find(f => f.id === id);
      if (!actor || !form) return { ok: false, error: 'unknown_form' };
      state.writes += 1;
      actor.current_form = form.label;
      (actor.entries || []).forEach(e => { if (e.kind === 'form') e.enabled = e.label === form.label; });
      return { ok: true };
    },
    async setManual(name, locked) {
      const actor = actors.find(a => a.name === name);
      actor.manual_locked = !!locked;
      state.writes += 1;
      return { ok: true };
    },
    async createIndependent(name, content, selectedFormId) {
      state.createdFrom=selectedFormId;
      if(state.failCreate){state.failCreate=false;throw Error('保存失败，请重试');}
      let actor=actors.find(a=>a.name===name);
      if(!actor) {
        if(!content)throw Error('请填写资料');
        actor={name,actor_id:'manual_'+name,forms:[],entries:[],aliases:[]};actors.push(actor);
      }
      actor.memory_enabled=true;actor.manual_locked=true;actor.memory_last_message=-1;
      const base=actor.forms.find(f=>f.id===selectedFormId)||actor.forms[0];
      actor.base_form_id=base?.id;actor.base_form_label=base?.label;actor.memory_stamp='memory-1';
      actor.current_form='独立记忆';actor.current_form_id='independent_'+name;
      actor.forms.push({id:actor.current_form_id,label:'独立记忆'});
      actor.entries.forEach(e=>e.enabled=false);
      actor.entries.push({id:actor.current_form_id,label:'独立记忆',kind:'form',enabled:true});
      actor.memory={notes:content||'已保存的角色资料'};state.writes++;
      return {ok:true};
    },
    async replaceIndependentBase(name,id,stamp) {
      const actor=actors.find(a=>a.name===name),form=actor?.forms.find(f=>f.id===id);
      if(!form||!actor.memory_enabled||stamp!==actor.memory_stamp)throw Error('资料已变化');
      actor.base_form_id=id;actor.base_form_label=form.label;actor.memory_stamp+='-next';state.writes++;
      return {ok:true};
    },
    async rollback(id) { state.writes += 1; return { ok: true, id }; },
    async enable() { state.writes += 1; return { ok: true }; }
  };

  window.__fakeBook = {
    state,
    actors,
    portraitData: {
      portraits: {
        portraits: [
          { actor_id: 'char_0', canonical_name: '塔露拉', variant: '斗士', image_url: svg('塔露拉', '#1e3a44'), applicability: { kind: '立绘', variant_label: '斗士' } },
          { actor_id: 'char_1', canonical_name: '阿米娅', variant: '本格', image_url: svg('阿米娅', '#2a2438'), applicability: { kind: '立绘', variant_label: '本格' } }
        ]
      }
    }
  };
})();
