import * as z from 'zod';

/**
 * “领料单”模板的字段定义（zod schema）。
 * 每个字段后面都用 .describe(...) 写了中文说明，模型会根据这些说明去理解该抽什么。
 * .nullable() 表示这个字段允许是 null（比如图片里没有这一项时）。
 */

// 明细表格里的一行包含哪些字段
export const materialRequisitionItemSchema = z.object({
  seq: z.string().nullable().describe('序号，保留原文前导零，如 "01"'),
  code: z.string().nullable().describe('物料代码'),
  materialName: z.string().nullable().describe('物料名称'),
  spec: z
    .string()
    .nullable()
    .describe('规格，空项为 null，符号如 "-" 按原文保留'),
  unit: z.string().nullable().describe('单位，如 kg'),
  requestedQuantity: z
    .number()
    .nullable()
    .describe('请领数量，按数字输出并保留手写小数点'),
  actualQuantity: z
    .number()
    .nullable()
    .describe('实发数量，按数字输出并保留手写小数点'),
  batchOrIncomingNo: z.string().nullable().describe('批号或进厂编号'),
  reportNo: z.string().nullable().describe('报告编号'),
});

// 整张领料单的字段：顶部信息 + 明细列表 + 底部签名
export const materialRequisitionSchema = z.object({
  department: z.string().nullable().describe('领料部门'),
  code: z.string().nullable().describe('顶部代码'),
  productNameSpec: z.string().nullable().describe('产品品名规格'),
  productBatchNo: z.string().nullable().describe('产品批号'),
  items: z
    .array(materialRequisitionItemSchema)
    .nullable()
    .describe('明细行列表，无明细时为 null'),
  remarks: z.string().nullable().describe('备注'),
  preparedBy: z
    .string()
    .nullable()
    .describe('制单签名，按原文识别，无法辨认填 null'),
  approvedBy: z.string().nullable().describe('审批签名'),
  warehouseKeeper: z.string().nullable().describe('仓管员签名'),
  reviewer: z.string().nullable().describe('复核人签名'),
  receiver: z.string().nullable().describe('领料人签名'),
});
