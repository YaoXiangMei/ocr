import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatOpenAI } from '@langchain/openai';
import type { HumanMessage } from '@langchain/core/messages';
import { createAgent, toolStrategy } from 'langchain';
import * as z from 'zod';
import {
  readNumberConfig,
  readStringConfig,
  EnvKey,
  DEFAULT_LLM_TIMEOUT_MS,
} from '../../config/env';
import { stableStringify } from '../schemas/json-schema';
import type { ExtractionSchema } from '../types';
import { inspectImageTool } from './tools/inspect-image.tool';

// Agent 缓存的条数上限，超过就整体清空（简单实现，够用即可）
export const MAX_AGENT_CACHE_SIZE = 20;

/**
 * 给模型的“系统提示词”：规定它扮演什么角色、怎么抽取、缺失时怎么办。
 */
export const OCR_SYSTEM_PROMPT = [
  '你是文档识别助手。根据用户消息中的页面图片，抽取符合字段定义的结构化信息。',
  '图片可能是手机拍摄的手写单据，手写字迹常与表格线、边框重叠。只要笔画可辨认，就应结合字段含义和上下文合理推断（如序号连续性、单位、物料名称、批号/报告编号格式、数量列规律），不要仅因压线或字迹潦草就填 null。',
  '只有内容确实空白、被打码或完全无法辨认时才填 null，不要编造图片中不存在的信息。',
  '数量列按数字输出并保留手写小数点；签名按原文识别，无法辨认填 null。',
  '需要核对某区域时调用工具 inspect_image。',
].join('\n');

/**
 * Agent 返回结果的形状：structuredResponse 就是模型按 schema 输出出的结构化数据。
 */
export interface OcrAgentResponse {
  structuredResponse?: unknown;
}

/**
 * 我们只用到 Agent 的 invoke 方法，所以定义一个最小接口，方便替换/模拟。
 */
export interface OcrAgent {
  invoke(input: { messages: HumanMessage[] }): Promise<OcrAgentResponse>;
}

/**
 * Agent 工厂：根据字段定义（schema）创建并缓存 AI Agent。
 * 为什么缓存？创建 Agent 有一定开销，相同 schema 的请求可以复用同一个实例。
 */
@Injectable()
export class OcrAgentFactory {
  // 缓存：key 是 schema 的规范化字符串，value 是对应的 Agent
  private readonly cache = new Map<string, OcrAgent>();
  // 模型客户端：整个应用只需要创建一个
  private readonly model: ChatOpenAI;

  constructor(config: ConfigService) {
    // 从环境变量读取模型配置，构造 ChatOpenAI（兼容任何 OpenAI 格式的接口）
    this.model = new ChatOpenAI({
      model: readStringConfig(config, EnvKey.LlmModel),
      apiKey: readStringConfig(config, EnvKey.LlmApiKey),
      configuration: { baseURL: readStringConfig(config, EnvKey.LlmBaseUrl) },
      timeout: readNumberConfig(
        config,
        EnvKey.LlmTimeoutMs,
        DEFAULT_LLM_TIMEOUT_MS,
      ),
      // 抽取任务需要稳定输出，温度固定为 0
      temperature: 0,
    });
  }

  /**
   * 根据 schema 获取 Agent：有缓存就用缓存，没有就创建一个。
   */
  getAgent(schema: ExtractionSchema): OcrAgent {
    const key = this.cacheKeyFor(schema);
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    // 缓存满了就简单粗暴地全部清空
    if (this.cache.size >= MAX_AGENT_CACHE_SIZE) {
      this.cache.clear();
    }
    // createAgent 创建“工具调用循环”型 Agent：
    // - model：用哪个模型
    // - tools：可调用的工具列表
    // - systemPrompt：系统提示词
    // - responseFormat: toolStrategy(schema) 让模型按 schema 输出结构化结果
    const agent = createAgent({
      model: this.model,
      tools: [inspectImageTool],
      systemPrompt: OCR_SYSTEM_PROMPT,
      responseFormat: toolStrategy(schema),
    }) as unknown as OcrAgent;
    this.cache.set(key, agent);
    return agent;
  }

  /**
   * 计算 schema 的缓存键。
   * 先把 zod schema 转成 JSON Schema，再做“稳定序列化”（键排序、required 排序），
   * 这样即使两个 schema 只是字段顺序不同，也能命中同一个缓存。
   */
  private cacheKeyFor(schema: ExtractionSchema): string {
    return stableStringify(normalizeRequired(z.toJSONSchema(schema)));
  }
}

/**
 * 递归处理 JSON Schema，把每一层的 required 数组排序。
 * required 表示“必填字段列表”，顺序不同并不影响含义，排序后更利于缓存命中。
 */
function normalizeRequired(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeRequired);
  }
  if (typeof value === 'object' && value !== null) {
    const normalized: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === 'required' && Array.isArray(child)) {
        normalized[key] = [...child].sort((a, b) =>
          String(a).localeCompare(String(b)),
        );
      } else {
        normalized[key] = normalizeRequired(child);
      }
    }
    return normalized;
  }
  return value;
}
