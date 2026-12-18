import { tool } from 'langchain';
import * as z from 'zod';
import { InspectAspect } from '../../enums';

/**
 * 工具名。LangChain 的 tool() 需要一个 name，用枚举统一管理避免写错。
 */
export enum OcrToolName {
  InspectImage = 'inspect_image',
}

/**
 * 不同区域的中文说明。模型调用工具时会传入 aspect，这里据此返回对应的提示文字。
 */
const ASPECT_HINT: Record<InspectAspect, string> = {
  [InspectAspect.Header]:
    '页面顶部区域（标题、领料部门、代码、产品品名规格、产品批号）',
  [InspectAspect.Items]:
    '中部明细表格（序号、代码、物料名称、规格、单位、数量、批号/进厂编号、报告编号）',
  [InspectAspect.Footer]:
    '底部区域（备注、制单、审批、仓管员、复核人、领料人签名）',
};

/**
 * 给 AI Agent 使用的工具：inspect_image。
 *
 * 说明：这个工具不返回图片本身（避免重复计费），只是返回一段提示文字，
 * 让模型“重新看一遍”指定区域并修正结果。它的主要作用是形成一个完整的
 * “模型调用工具 → 再输出结果”的循环，后续也可以换成真正裁剪图片的工具。
 */
export const inspectImageTool = tool(
  // 第一个参数是工具被调用时执行的函数：根据传入的 aspect 返回提示文本
  ({ aspect }) =>
    `请重新仔细观察页面图片的${ASPECT_HINT[aspect]}（aspect=${aspect}），核对已抽取字段，必要时修正后输出最终结果。`,
  {
    // 工具名称
    name: OcrToolName.InspectImage,
    // 工具描述：模型会根据这段描述判断什么时候该调用这个工具
    description:
      '当某个区域（顶部/明细表/底部签名区）的字迹、数字或符号不确定时调用，获取重新审视该区域的提示。',
    // 工具参数的定义（zod schema）：只有一个 aspect 参数，且只能取 InspectAspect 里的值
    schema: z.object({
      aspect: z.enum(InspectAspect).describe('需要重新审视的区域'),
    }),
  },
);
