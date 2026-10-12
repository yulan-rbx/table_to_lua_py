// JSON 配置导出：与 Lua / TypeScript 同源（复用嵌套解析与值转换口径）
// 键名同样做空格 / 连字符 → 下划线清洗，保证三种输出的字段名一致；JSON 不支持注释，headerComment 忽略

import type { DataFrame } from './dataframe';
import { isValidValue, ValueList, type ConvertOptions } from './converter';
import { buildRecords, cellToJsValue, cleanKey, useRecordForm, type JsPrimitive } from './records';

export interface JsonRecord {
  [key: string]: JsPrimitive | JsPrimitive[] | JsonRecord | JsonRecord[];
}
export type JsonOutput = JsonRecord[] | (JsPrimitive | null)[][];

function subObject(item: Map<string, unknown>): JsonRecord {
  const obj: JsonRecord = {};
  for (const [k, v] of item) obj[cleanKey(k)] = cellToJsValue(v as JsPrimitive);
  return obj;
}

/** 转为可直接 JSON.stringify 的值：键值对 / 嵌套 → 对象数组；数组 / 数字索引 → 二维数组（空值为 null） */
export function dataframeToJsonValue(df: DataFrame, options: ConvertOptions): JsonOutput {
  if (!useRecordForm(df, options)) {
    return df.rows.map((row) =>
      df.columns.map((_, i) => {
        const val = row[i];
        return isValidValue(val) ? cellToJsValue(val) : null;
      })
    );
  }

  return buildRecords(df, options).map((record) => {
    const obj: JsonRecord = {};
    for (const [key, value] of record) {
      const k = cleanKey(key);
      if (value instanceof ValueList) {
        obj[k] = value.values.map((v) => cellToJsValue(v));
      } else if (Array.isArray(value)) {
        obj[k] = value.map(subObject);
      } else if (value instanceof Map) {
        obj[k] = subObject(value);
      } else {
        obj[k] = cellToJsValue(value);
      }
    }
    return obj;
  });
}

export function dataframeToJson(df: DataFrame, options: ConvertOptions): string {
  const { indentWidth = 4 } = options;
  return JSON.stringify(dataframeToJsonValue(df, options), null, indentWidth);
}
