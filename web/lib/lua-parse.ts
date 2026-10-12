// Luau 配置解析：只解析数据表字面量（导出格式的逆过程），不执行任何代码
// 支持注释、local/全局赋值、return、Luau 类型注解与 type 别名；Roblox 构造调用还原为单元格写法

/** 解析结果的通用中间结构（JSON 也转成它）：对象用有序键值对保存，保证列顺序 */
export type CfgValue = string | number | boolean | null | CfgValue[] | CfgObject;
export interface CfgObject {
  kind: 'object';
  entries: [string, CfgValue][];
}

export function isCfgObject(v: CfgValue): v is CfgObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

type TokType = 'name' | 'string' | 'number' | 'punct' | 'eof';
interface Token {
  type: TokType;
  value: string;
  num?: number;
  start: number;
  end: number;
  line: number;
}

export class LuaParseError extends Error {}

/** 构造调用 → 单元格字面量（converter.convertRobloxLiteral 的逆映射） */
const ROBLOX_CTORS: Record<string, string> = {
  'Vector3.new': 'Vector3',
  'Vector2.new': 'Vector2',
  'Color3.fromRGB': 'Color3',
  'UDim.new': 'UDim',
  'UDim2.new': 'UDim2',
  'CFrame.new': 'CFrame',
};

function longBracketLevel(src: string, i: number): number {
  // src[i] === '['，返回 [==[ 中 = 的个数，不是长括号返回 -1
  let j = i + 1;
  while (src[j] === '=') j++;
  return src[j] === '[' ? j - i - 1 : -1;
}

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;

  const fail = (msg: string): never => {
    throw new LuaParseError(`第 ${line} 行：${msg}`);
  };

  const readLong = (level: number): string => {
    // i 指向开头的 [
    const close = ']' + '='.repeat(level) + ']';
    const bodyStart = i + level + 2;
    const endIdx = src.indexOf(close, bodyStart);
    if (endIdx < 0) fail('长字符串 / 长注释未闭合');
    let body = src.slice(bodyStart, endIdx);
    line += (body.match(/\n/g) ?? []).length;
    if (body.startsWith('\r\n')) body = body.slice(2);
    else if (body.startsWith('\n')) body = body.slice(1);
    i = endIdx + close.length;
    return body;
  };

  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v' || c === '﻿') {
      i++;
      continue;
    }
    // 注释
    if (c === '-' && src[i + 1] === '-') {
      i += 2;
      if (src[i] === '[') {
        const level = longBracketLevel(src, i);
        if (level >= 0) {
          readLong(level);
          continue;
        }
      }
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    const start = i;
    // 字符串
    if (c === '"' || c === "'" || c === '`') {
      i++;
      let out = '';
      while (true) {
        if (i >= n) fail('字符串未闭合');
        const ch = src[i];
        if (ch === c) {
          i++;
          break;
        }
        if (ch === '\n') fail('字符串未闭合');
        if (ch === '\\') {
          const e = src[i + 1];
          i += 2;
          switch (e) {
            case 'n': out += '\n'; break;
            case 't': out += '\t'; break;
            case 'r': out += '\r'; break;
            case 'a': out += '\x07'; break;
            case 'b': out += '\b'; break;
            case 'f': out += '\f'; break;
            case 'v': out += '\v'; break;
            case '\\': out += '\\'; break;
            case '"': out += '"'; break;
            case "'": out += "'"; break;
            case '`': out += '`'; break;
            case '{': out += '{'; break;
            case '\n': out += '\n'; line++; break;
            case 'z':
              while (i < n && /\s/.test(src[i])) {
                if (src[i] === '\n') line++;
                i++;
              }
              break;
            case 'x': {
              const hex = src.slice(i, i + 2);
              if (!/^[0-9a-fA-F]{2}$/.test(hex)) fail('非法的 \\x 转义');
              out += String.fromCharCode(parseInt(hex, 16));
              i += 2;
              break;
            }
            case 'u': {
              const m = /^\{([0-9a-fA-F]+)\}/.exec(src.slice(i));
              if (!m) fail('非法的 \\u 转义');
              out += String.fromCodePoint(parseInt(m![1], 16));
              i += m![0].length;
              break;
            }
            default: {
              if (e !== undefined && /[0-9]/.test(e)) {
                const m = /^[0-9]{1,3}/.exec(src.slice(i - 1))!;
                out += String.fromCharCode(Number(m[0]));
                i += m[0].length - 1;
              } else {
                fail(`非法的转义 \\${e ?? ''}`);
              }
            }
          }
          continue;
        }
        out += ch;
        i++;
      }
      tokens.push({ type: 'string', value: out, start, end: i, line });
      continue;
    }
    if (c === '[') {
      const level = longBracketLevel(src, i);
      if (level >= 0) {
        const body = readLong(level);
        tokens.push({ type: 'string', value: body, start, end: i, line });
        continue;
      }
    }
    // 数字（Luau 允许 _ 分隔）
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m =
        /^0[xX][0-9a-fA-F_]+/.exec(src.slice(i)) ??
        /^0[bB][01_]+/.exec(src.slice(i)) ??
        /^(?:[0-9][0-9_]*\.?[0-9_]*|\.[0-9][0-9_]*)(?:[eE][+-]?[0-9_]+)?/.exec(src.slice(i))!;
      const text = m[0];
      const clean = text.replaceAll('_', '');
      const num = /^0[bB]/.test(clean) ? parseInt(clean.slice(2), 2) : Number(clean);
      if (!Number.isFinite(num)) fail(`非法数字 ${text}`);
      i += text.length;
      tokens.push({ type: 'number', value: text, num, start, end: i, line });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      i += m[0].length;
      tokens.push({ type: 'name', value: m[0], start, end: i, line });
      continue;
    }
    // 多字符符号只区分 :: 和 ...，其余逐字符
    const two = src.slice(i, i + 2);
    if (two === '::') {
      i += 2;
      tokens.push({ type: 'punct', value: '::', start, end: i, line });
      continue;
    }
    if (src.slice(i, i + 3) === '...') {
      i += 3;
      tokens.push({ type: 'punct', value: '...', start, end: i, line });
      continue;
    }
    if (['==', '~=', '<=', '>=', '..'].includes(two)) {
      i += 2;
      tokens.push({ type: 'punct', value: two, start, end: i, line });
      continue;
    }
    i++;
    tokens.push({ type: 'punct', value: c, start, end: i, line });
  }
  tokens.push({ type: 'eof', value: '', start: n, end: n, line });
  return tokens;
}

class Parser {
  pos = 0;
  constructor(
    private src: string,
    private toks: Token[]
  ) {}

  peek(off = 0): Token {
    return this.toks[Math.min(this.pos + off, this.toks.length - 1)];
  }
  next(): Token {
    return this.toks[this.pos++];
  }
  is(value: string, off = 0): boolean {
    const t = this.peek(off);
    return t.type === 'punct' && t.value === value;
  }
  fail(msg: string, t: Token = this.peek()): never {
    throw new LuaParseError(`第 ${t.line} 行：${msg}`);
  }
  expect(value: string): Token {
    if (!this.is(value)) this.fail(`应为 "${value}"，实际为 "${this.peek().value || '文件结尾'}"`);
    return this.next();
  }

  /** 跳过成对括号（含嵌套），pos 停在闭括号之后 */
  skipBalanced(): void {
    const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']', '<': '>' };
    const open = this.next();
    const stack = [pairs[open.value]];
    while (stack.length > 0) {
      const t = this.next();
      if (t.type === 'eof') this.fail('括号未闭合', open);
      if (t.type !== 'punct') continue;
      if (t.value === stack[stack.length - 1]) stack.pop();
      else if (pairs[t.value] && t.value !== '<') stack.push(pairs[t.value]);
    }
  }

  parseValue(): CfgValue {
    const t = this.peek();
    let value: CfgValue;
    if (this.is('{')) {
      value = this.parseTable();
    } else if (t.type === 'string') {
      this.next();
      value = t.value;
    } else if (t.type === 'number') {
      this.next();
      value = t.num!;
    } else if (this.is('-') && this.peek(1).type === 'number') {
      this.next();
      value = -this.next().num!;
    } else if (t.type === 'name' && (t.value === 'true' || t.value === 'false')) {
      this.next();
      value = t.value === 'true';
    } else if (t.type === 'name' && t.value === 'nil') {
      this.next();
      value = null;
    } else if (t.type === 'name') {
      value = this.parseReference();
    } else {
      this.fail(`无法识别的值 "${t.value || '文件结尾'}"`);
    }
    // Luau 类型断言 value :: Type —— 丢弃类型部分
    if (this.is('::')) {
      this.next();
      this.skipType();
    }
    return value;
  }

  /** 标识符链 / 函数调用：Roblox 构造还原为 Vector3(1,2,3)，其余保留源码文本 */
  parseReference(): CfgValue {
    const first = this.next();
    let path = first.value;
    while ((this.is('.') || this.is(':')) && this.peek(1).type === 'name') {
      path += this.next().value + this.next().value;
    }
    if (!this.is('(')) return path;

    const args: CfgValue[] = [];
    let numeric = true;
    this.next();
    while (!this.is(')')) {
      const v = this.parseValue();
      if (typeof v !== 'number') numeric = false;
      args.push(v);
      if (this.is(',')) this.next();
      else if (!this.is(')')) this.fail('函数参数之间应为 ","');
    }
    const close = this.next();
    const short = ROBLOX_CTORS[path];
    if (short && numeric) return `${short}(${args.join(',')})`;
    return this.src.slice(first.start, close.end);
  }

  parseTable(): CfgValue {
    const open = this.expect('{');
    const positional: CfgValue[] = [];
    const keyed: [string | number, CfgValue][] = [];
    // 记录原始顺序：位置项与键值项混排时按出现顺序输出
    const all: { key: string | number | null; value: CfgValue }[] = [];

    while (!this.is('}')) {
      if (this.peek().type === 'eof') this.fail('表未闭合', open);
      let key: string | number | null = null;
      if (this.is('[')) {
        this.next();
        const k = this.parseValue();
        this.expect(']');
        this.expect('=');
        if (typeof k === 'number' || typeof k === 'string') key = k;
        else this.fail('表的键只支持字符串或数字');
      } else if (this.peek().type === 'name' && this.is('=', 1)) {
        key = this.next().value;
        this.next();
      }
      const value = this.parseValue();
      if (key === null) positional.push(value);
      else keyed.push([key, value]);
      all.push({ key, value });
      if (this.is(',') || this.is(';')) this.next();
      else if (!this.is('}')) this.fail('表元素之间应为 "," 或 ";"');
    }
    this.next();

    // 纯位置项，或键恰为 1..n 的整数 → 数组
    if (keyed.length === 0) return positional;
    if (positional.length === 0) {
      const nums = keyed.map(([k]) => k);
      if (nums.every((k) => typeof k === 'number')) {
        const sorted = [...(nums as number[])].sort((a, b) => a - b);
        if (sorted.every((k, idx) => k === idx + 1)) {
          const arr: CfgValue[] = new Array(sorted.length);
          for (const [k, v] of keyed) arr[(k as number) - 1] = v;
          return arr;
        }
      }
    }
    let posIdx = 0;
    const entries: [string, CfgValue][] = all.map(({ key, value }) => [
      key === null ? String(++posIdx) : String(key),
      value,
    ]);
    return { kind: 'object', entries };
  }

  /** 跳过一个 Luau 类型表达式（类型注解 / 类型别名右侧） */
  skipType(): void {
    const stop = new Set(['=', ',', ')', '}', ']', ';']);
    while (true) {
      const t = this.peek();
      if (t.type === 'eof') return;
      if (t.type === 'punct' && stop.has(t.value)) return;
      if (t.type === 'punct' && ['{', '(', '['].includes(t.value)) {
        this.skipBalanced();
        continue;
      }
      if (t.type === 'punct' && t.value === '<') {
        this.skipBalanced();
        continue;
      }
      // 换行处的下一条语句开头（local / return 等）也意味着类型结束
      if (t.type === 'name' && ['local', 'return', 'export', 'type', 'function'].includes(t.value)) {
        const prev = this.toks[this.pos - 1];
        if (prev && prev.line < t.line) return;
      }
      this.next();
    }
  }

  /**
   * 顶层扫描：收集 `local X = {...}` / `X = {...}` / `return {...}` / `return X`，
   * 跳过 type 别名；返回 return 指向的表，没有 return 时取第一个表
   */
  parseProgram(): CfgValue {
    const assigned = new Map<string, CfgValue>();
    let firstTable: CfgValue | undefined;

    while (this.peek().type !== 'eof') {
      const t = this.peek();
      // export type X = ... / type X = ...
      if (t.type === 'name' && (t.value === 'export' || t.value === 'type')) {
        if (t.value === 'export') this.next();
        if (this.peek().value === 'type' && this.peek(1).type === 'name') {
          this.next();
          this.next();
          if (this.is('<')) this.skipBalanced();
          if (this.is('=')) {
            this.next();
            this.skipType();
          }
          continue;
        }
      }
      if (t.type === 'name' && t.value === 'return') {
        this.next();
        if (this.is('{')) return this.parseTable();
        if (this.peek().type === 'name' && assigned.has(this.peek().value)) {
          return assigned.get(this.peek().value)!;
        }
        break;
      }
      if (t.type === 'name' && t.value === 'local' && this.peek(1).type === 'name') {
        this.next();
        const name = this.next().value;
        if (this.is(':')) {
          this.next();
          this.skipType();
        }
        if (this.is('=')) {
          this.next();
          if (this.is('{')) {
            const v = this.parseTable();
            assigned.set(name, v);
            firstTable ??= v;
          }
        }
        continue;
      }
      if (t.type === 'name' && this.is('=', 1) && this.peek(2).type === 'punct' && this.peek(2).value === '{') {
        const name = this.next().value;
        this.next();
        const v = this.parseTable();
        assigned.set(name, v);
        firstTable ??= v;
        continue;
      }
      if (this.is('{') && this.pos === 0) {
        // 整个文件就是一个表字面量
        return this.parseTable();
      }
      this.next();
    }
    if (firstTable === undefined) throw new LuaParseError('没有找到数据表（应形如 local data = { ... } 或 return { ... }）');
    return firstTable;
  }
}

/** 解析 Luau 配置文本，返回其中的数据表 */
export function parseLuaConfig(src: string): CfgValue {
  const parser = new Parser(src, tokenize(src));
  return parser.parseProgram();
}

/** JSON → CfgValue（对象保留键顺序） */
export function jsonToCfg(value: unknown): CfgValue {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(jsonToCfg);
  if (typeof value === 'object') {
    return {
      kind: 'object',
      entries: Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, jsonToCfg(v)]),
    };
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') return value;
  return String(value);
}

export type ConfigFormat = 'lua' | 'json';

/** 自动识别 JSON / Luau：以 { 或 [ 开头且能被 JSON.parse 解析则按 JSON，否则按 Luau */
export function parseConfigText(text: string): { format: ConfigFormat; value: CfgValue } {
  const trimmed = text.trim();
  if (!trimmed) throw new LuaParseError('内容为空');
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return { format: 'json', value: jsonToCfg(JSON.parse(trimmed)) };
    } catch {
      // 不是合法 JSON，继续按 Luau 解析（Luau 表字面量也以 { 开头）
    }
  }
  return { format: 'lua', value: parseLuaConfig(text) };
}
