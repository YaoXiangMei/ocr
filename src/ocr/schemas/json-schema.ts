import Ajv from 'ajv';
import * as z from 'zod';
import { ErrorCode } from '../../common/enums';
import { AppError } from '../../common/errors';
import type { ExtractionSchema } from '../types';

/**
 * 这个文件负责：把用户传入的标准 JSON Schema 转换成项目内部使用的 zod schema。
 *
 * 为什么要转换？
 * - 调用方（前端/其他系统）习惯用 JSON Schema 描述字段；
 * - 但 LangChain 的 responseFormat 要求参数定义必须是 zod schema。
 * 所以这里做一次“翻译”，同时限制只支持一部分关键字，防止太复杂或危险的写法。
 */

// 用于表示“普通 JSON 对象”的类型别名
type JsonObject = Record<string, unknown>;

/**
 * 我们允许调用方使用的 JSON Schema 关键字（白名单）。
 * 不在这个列表里的关键字（如 $ref、pattern 等）会直接报“不支持”。
 */
const SUPPORTED_KEYWORDS = new Set([
  'type',
  'properties',
  'required',
  'items',
  'enum',
  'description',
  'additionalProperties',
  'anyOf',
]);

// 提前创建一个 Ajv 校验器，用来检查 JSON Schema 本身写得合不合法
const ajv = new Ajv({ allErrors: true, strict: false });

/**
 * 快速构造一个“schema 不合法”的业务错误。
 * path 用来说明是哪一段写错了，比如 "$.properties.a"。
 */
function invalidSchema(message: string, path?: string): AppError {
  return new AppError(
    ErrorCode.InvalidSchema,
    message,
    path === undefined ? undefined : { path },
  );
}

/**
 * 判断一个值是不是“普通对象”（不是 null、不是数组）。
 * 很多地方需要先确认拿到的确实是一个 JSON 对象，再继续处理。
 */
function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 如果 JSON Schema 里写了 description，就把它加到 zod schema 上。
 * description 会帮助大模型理解字段含义。
 */
function withDescription(
  schema: z.ZodTypeAny,
  description: string | undefined,
): z.ZodTypeAny {
  return description === undefined ? schema : schema.describe(description);
}

/**
 * 把 JSON Schema 的 enum（枚举）转换成 zod 的对应写法。
 * - 全是字符串：用 z.enum / z.literal
 * - 混合类型：用 z.literal 组合 + z.union
 */
function buildEnumSchema(values: unknown[], path: string): z.ZodTypeAny {
  if (values.length === 0) {
    throw invalidSchema('"enum" must not be empty', path);
  }
  // 全部是字符串时，优先用 zod 的 enum
  if (values.every((value) => typeof value === 'string')) {
    const [first, ...rest] = values as string[];
    if (rest.length === 0) {
      return z.literal(first);
    }
    return z.enum([first, ...rest] as [string, ...string[]]);
  }
  // 否则逐个值转成 literal（固定值）
  const literals = values.map((value) => {
    if (value === null) {
      return z.null();
    }
    if (['string', 'number', 'boolean'].includes(typeof value)) {
      return z.literal(value as string | number | boolean);
    }
    throw invalidSchema('Unsupported "enum" value type', path);
  });
  if (literals.length === 1) {
    return literals[0];
  }
  return z.union(
    literals as unknown as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]],
  );
}

/**
 * 转换 type: "object" 的节点：
 * - 处理 properties（对象有哪些字段）
 * - 处理 required（哪些字段必填，不填就变成可选）
 * - 处理 additionalProperties（false 表示不允许出现多余字段）
 */
function buildObjectSchema(node: JsonObject, path: string): z.ZodTypeAny {
  const propertiesValue = node.properties ?? {};
  if (!isPlainObject(propertiesValue)) {
    throw invalidSchema('"properties" must be an object', path);
  }
  const requiredValue = node.required ?? [];
  if (
    !Array.isArray(requiredValue) ||
    requiredValue.some((key) => typeof key !== 'string')
  ) {
    throw invalidSchema('"required" must be an array of strings', path);
  }
  const required = requiredValue as string[];
  // required 里提到的字段必须在 properties 里真实存在
  // 这里用 hasOwnProperty 而不是直接属性访问，避免 "__proto__" 这类特殊键造成误判
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(propertiesValue, key)) {
      throw invalidSchema(
        `"required" references unknown property "${key}"`,
        `${path}.required`,
      );
    }
  }

  // shape 用 Object.create(null) 创建（没有原型链的空对象），
  // 这样字段名即使叫 "__proto__" 也能正常保存，不会被悄悄丢掉
  const shape: Record<string, z.ZodTypeAny> = Object.create(null);
  for (const [key, propertyValue] of Object.entries(propertiesValue)) {
    let propertySchema = convertNode(
      propertyValue,
      `${path}.properties.${key}`,
    );
    // 不在 required 里 → 这个字段是可选的
    if (!required.includes(key)) {
      propertySchema = propertySchema.optional();
    }
    shape[key] = propertySchema;
  }

  let objectSchema: z.ZodTypeAny = z.object(shape);
  const additional = node.additionalProperties;
  if (additional === false) {
    // strict() 表示多出来的未知字段会被拒绝
    objectSchema = (objectSchema as z.ZodObject<z.ZodRawShape>).strict();
  } else if (additional !== undefined && additional !== true) {
    throw invalidSchema(
      '"additionalProperties" only supports boolean values',
      path,
    );
  }
  return objectSchema;
}

/**
 * 判断一个值是否符合 JSON Schema 里写的 type（例如 string、integer、array）。
 * 用于检查 enum 的值是否和 type 一致。
 */
function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    default:
      return false;
  }
}

/**
 * 递归转换 JSON Schema 的“单个节点”为 zod schema。
 * path 会一路带上当前所在位置，出错时方便定位，例如 "$.properties.items.items"。
 */
function convertNode(node: unknown, path: string): z.ZodTypeAny {
  if (!isPlainObject(node)) {
    throw invalidSchema('Schema node must be an object', path);
  }
  // 只允许白名单里的关键字
  for (const key of Object.keys(node)) {
    if (!SUPPORTED_KEYWORDS.has(key)) {
      throw invalidSchema(`Unsupported JSON Schema keyword "${key}"`, path);
    }
  }
  const description =
    typeof node.description === 'string' ? node.description : undefined;

  // 分支 1：anyOf（满足其中任意一个分支即可）
  if (node.anyOf !== undefined) {
    for (const key of Object.keys(node)) {
      if (key !== 'anyOf' && key !== 'description') {
        throw invalidSchema(`"${key}" cannot be combined with "anyOf"`, path);
      }
    }
    if (!Array.isArray(node.anyOf) || node.anyOf.length < 2) {
      throw invalidSchema(
        '"anyOf" must be an array with at least 2 items',
        path,
      );
    }
    const options = node.anyOf.map((option, index) =>
      convertNode(option, `${path}.anyOf[${index}]`),
    );
    const union = z.union(
      options as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]],
    );
    return withDescription(union, description);
  }

  // 分支 2：enum（值只能是列表里的某一个）
  if (node.enum !== undefined) {
    for (const key of Object.keys(node)) {
      if (key !== 'enum' && key !== 'description' && key !== 'type') {
        throw invalidSchema(`"${key}" cannot be combined with "enum"`, path);
      }
    }
    if (!Array.isArray(node.enum)) {
      throw invalidSchema('"enum" must be an array', path);
    }
    // 如果同时写了 type，enum 里的每个值都必须符合该 type
    if (
      node.type !== undefined &&
      (typeof node.type !== 'string' ||
        !node.enum.every((value) => matchesType(value, node.type as string)))
    ) {
      throw invalidSchema('"enum" values must match "type"', path);
    }
    return withDescription(buildEnumSchema(node.enum, path), description);
  }

  // 分支 3：普通节点，必须写明 type
  const type = node.type;
  if (typeof type !== 'string') {
    throw invalidSchema('Missing "type"', path);
  }

  let schema: z.ZodTypeAny;
  switch (type) {
    case 'object':
      schema = buildObjectSchema(node, path);
      break;
    case 'array': {
      if (node.items === undefined) {
        throw invalidSchema('Array schema requires "items"', path);
      }
      // 数组的 items 可以是“每一项的 schema”；元组写法（items 是数组）不支持
      if (Array.isArray(node.items)) {
        throw invalidSchema('Tuple "items" is not supported', path);
      }
      schema = z.array(convertNode(node.items, `${path}.items`));
      break;
    }
    case 'string':
      schema = z.string();
      break;
    case 'number':
      schema = z.number();
      break;
    case 'integer':
      schema = z.number().int();
      break;
    case 'boolean':
      schema = z.boolean();
      break;
    case 'null':
      schema = z.null();
      break;
    default:
      throw invalidSchema(`Unsupported type "${type}"`, path);
  }
  return withDescription(schema, description);
}

/**
 * 对外的主要函数：把任意输入（通常是 JSON.parse 后的对象）转换成 zod schema。
 * 会依次做：顶层必须是 object → Ajv 校验 JSON Schema 合法性 → 递归转换 → 结果必须是 ZodObject。
 */
export function jsonSchemaToZod(input: unknown): ExtractionSchema {
  if (!isPlainObject(input)) {
    throw invalidSchema('Schema must be a JSON object');
  }
  if (input.type !== 'object') {
    throw invalidSchema('Top-level schema type must be "object"', '$');
  }
  let valid: boolean;
  try {
    const result = ajv.validateSchema(input);
    if (result instanceof Promise) {
      throw invalidSchema('Async JSON Schema validation is not supported', '$');
    }
    valid = result;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    // Ajv 自己在校验时抛的异常，也统一归为“schema 不合法”，而不是内部错误
    throw invalidSchema(
      `Invalid JSON Schema: ${error instanceof Error ? error.message : String(error)}`,
      '$',
    );
  }
  if (!valid) {
    throw invalidSchema(
      `Invalid JSON Schema: ${ajv.errorsText(ajv.errors)}`,
      '$',
    );
  }
  const schema = convertNode(input, '$');
  // 顶层必须是对象 schema，防止用 anyOf/enum 等方式绕过“顶层必须是 object”的约束
  if (!(schema instanceof z.ZodObject)) {
    throw invalidSchema('Top-level schema must be an object schema', '$');
  }
  return schema as ExtractionSchema;
}

/**
 * 解析用户通过表单传来的自定义 schema 字符串。
 */
export function parseCustomSchema(raw: string): ExtractionSchema {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw invalidSchema('Schema is not valid JSON');
  }
  return jsonSchemaToZod(parsed);
}

/**
 * 递归地把对象里的键按字母排序，生成一种“稳定的结构”。
 * 这样同一个对象无论原本键的顺序如何，最后序列化出来的字符串都一样。
 * seen 用来记录当前递归路径上已经访问过的对象，发现循环引用时直接报错。
 */
function sortKeys(value: unknown, seen: WeakSet<object>): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw new Error('Cannot stableStringify circular structure');
    }
    seen.add(value);
    const mapped = value.map((item) => sortKeys(item, seen));
    seen.delete(value);
    return mapped;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) {
      throw new Error('Cannot stableStringify circular structure');
    }
    seen.add(value);
    const sorted: JsonObject = Object.create(null);
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortKeys(value[key], seen);
    }
    seen.delete(value);
    return sorted;
  }
  return value;
}

/**
 * 稳定序列化：把值转成 JSON 字符串，但键的顺序是固定的。
 * 主要用来给 schema 生成缓存键。
 */
export function stableStringify(value: unknown): string {
  const serialized = JSON.stringify(sortKeys(value, new WeakSet()));
  return serialized === undefined ? 'undefined' : serialized;
}
