// <ark_turn> 控制块协议：从正文提取/隐藏，解析为结果包。显示时隐藏（正则由导出提供）。
'use strict';

const TURN_RE = /<ark_turn>\s*([\s\S]*?)\s*<\/ark_turn>/;
const TURN_RE_G = /<ark_turn>\s*[\s\S]*?\s*<\/ark_turn>/g;

// Pair explicit Chinese speech openings per paragraph, never rewrite words.
// Code and control payloads are preserved byte-for-byte. Not a general quote guesser.
function repairDialogueParagraphs(text) {
  if (typeof text !== 'string') return text;
  const protectedParts = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\r\n]*`|<ark_turn>[\s\S]*?(?:<\/ark_turn>|$)/g;
  const protectedRanges = [...text.matchAll(protectedParts)].map(match => [match.index, match.index + match[0].length]);
  let protectedIndex = 0;
  return text.replace(/[^\r\n]+/g, (line, offset) => {
    while (protectedRanges[protectedIndex] && protectedRanges[protectedIndex][1] <= offset) protectedIndex++;
    const range = protectedRanges[protectedIndex];
    // Skip the entire line if it intersects code: never split a balanced
    // speech line around an inline code span and invent another quote.
    if (range && range[0] < offset + line.length && range[1] > offset) return line;
    const at = line.lastIndexOf('“');
    if (at < 0 || line.indexOf('”', at) >= 0) return line;
    const prefix = line.slice(0, at).trimEnd();
    if (prefix && !/[：，,:]$/.test(prefix)) return line;
    if (!line.slice(at + 1).trim()) return line;
    const trailing = line.match(/[ \t]*$/)[0];
    return line.slice(0, line.length - trailing.length) + '”' + trailing;
  });
}


// Only shorten the visible status. Give time and next action their own
// space before shortening the event. Never rewrite a memory or dialogue.
function compactStatus(raw) {
  const size = text => Array.from(text).length;
  const clip = (text, budget) => size(text) <= budget ? text : Array.from(text).slice(0, Math.max(0,budget-1)).join('') + '…';
  const prefix = '当前情况：';
  const body = raw.replace(/\*\*/g,'').trim();
  if (size(prefix + body) <= 100) return prefix + body;
  const parts = body.split(/[｜|]/).map(p => p.trim()).filter(Boolean);
  const last = re => parts.slice().reverse().find(p => re.test(p)) || '';
  const time = last(/^(?:已知|当前|场景)?(?:日期|时间)[：:]/);
  const next = last(/^下一步(?:剧情|行动|计划)?[：:]/);
  const event = last(/^(?:(?:当前|本轮)?(?:事件|剧情|状态|进展))[：:]/) ||
    parts.filter(p=>p!==time && p!==next).join('｜');
  const fields = [time, event, next].filter(Boolean);
  if (!fields.length) return clip(prefix + body,100);
  let budget = 100 - size(prefix) - fields.length + 1;
  const sizes = fields.map(size);
  const order = fields.map((_,i)=>i).sort((a,b)=>sizes[a]-sizes[b]);
  order.forEach((i,done)=>{
    const take = Math.min(sizes[i],Math.floor(budget/(fields.length-done)));
    fields[i] = clip(fields[i],take); budget -= take;
  });
  return prefix + fields.join('｜');
}
function limitCurrentStatus(text) {
  if (typeof text !== 'string') return text;
  return text.split(/(<wave_plan>[\s\S]*?<\/wave_plan>|<ark_draft>[\s\S]*?<\/ark_draft>|<ark_turn>[\s\S]*?<\/ark_turn>|<!--[\s\S]*?-->|\x60{3}[\s\S]*?\x60{3}|~~~[\s\S]*?~~~)/g)
    .map((part,i)=>i%2?part:part.replace(/(^|\n)[ \t>]*(?:\*\*)?当前情况(?:\*\*)?[ \t]*[：:｜|]([^\r\n]*)/g,(all,start,body)=>{
      const at=body.search(/[｜|][ \t]*(?:\*\*)?(?:好感(?:度)?|角色记忆)[ \t]*[｜|]/);
      const suffix=at<0?'':body.slice(at).replace(/^[｜|]\s*/,'');
      return start+compactStatus(at<0?body:body.slice(0,at))+(suffix?'\n'+suffix:'');
    })).join('');
}

function extractTurnBlock(text) {
  if (typeof text !== 'string') return { found: false, json: null, raw: null, cleanText: text || '' };
  const m = text.match(TURN_RE);
  if (!m) return { found: false, json: null, raw: null, cleanText: text };
  let json = null, parseError = null;
  try { json = JSON.parse(m[1]); } catch (e) { parseError = e.message; }
  return { found: true, json, raw: m[0], parseError, cleanText: text.replace(TURN_RE, '').trim() };
}

function stripTurnBlock(text) { return typeof text === 'string' ? text.replace(TURN_RE_G, '').trim() : (text || ''); }

// 供宿主导出的显示正则（匹配并隐藏控制块）。
const DISPLAY_REGEX = { find: '<ark_turn>\\s*[\\s\\S]*?\\s*</ark_turn>', replace: '', flags: 'g', name: 'ARK剧情控制块隐藏' };

const api = { TURN_RE, TURN_RE_G, extractTurnBlock, stripTurnBlock, repairDialogueParagraphs, limitCurrentStatus, DISPLAY_REGEX };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') { globalThis.__ARK_ADAPTER_PROTOCOL__ = api; }

