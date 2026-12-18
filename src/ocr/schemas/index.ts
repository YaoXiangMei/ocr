import { TemplateName } from '../enums';
import type { ExtractionSchema } from '../types';
import { materialRequisitionSchema } from './material-requisition';

/**
 * 模板注册表：把“模板名”和“对应的 zod schema”对应起来。
 * 以后要新增模板，就在这里加一行，并实现对应的 schema 文件。
 */
const TEMPLATE_SCHEMAS: Record<TemplateName, ExtractionSchema> = {
  [TemplateName.MaterialRequisition]: materialRequisitionSchema,
};

/**
 * 根据模板名取出对应的 zod schema。
 */
export function getTemplateSchema(name: TemplateName): ExtractionSchema {
  return TEMPLATE_SCHEMAS[name];
}

/**
 * 把用户传进来的字符串转成 TemplateName 枚举。
 * 不认识的名字返回 undefined（由调用方决定怎么报错）。
 */
export function parseTemplateName(raw: string): TemplateName | undefined {
  const values = Object.values(TemplateName) as string[];
  return values.includes(raw) ? (raw as TemplateName) : undefined;
}
