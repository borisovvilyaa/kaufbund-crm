import { BadRequestException } from '@nestjs/common';
import type { AiAgentTool } from '../providers/ai-agent-provider.interface.js';
import { assertJsonSchema } from '../tools/ai-json-schema.js';
import type { AiJsonSchema } from '../tools/ai-tool.types.js';

export const DELEGATION_TOOL = 'delegate_tasks';
export const DELEGATION_SEQUENCE_BASE = 100;
export const MAX_DELEGATED_TOOLS = 4;
export const MAX_DELEGATION_CHILDREN = 8;
export const MAX_DELEGATED_STEPS = 4;

const strings = (maximum: number, itemLength: number): AiJsonSchema => ({
  type: 'array', maxItems: maximum, items: { type: 'string', minLength: 1, maxLength: itemLength },
});

function delegationSchema(maxTasks: number): AiJsonSchema {
  return {
    type: 'object', additionalProperties: false, required: ['tasks'],
    properties: {
      tasks: {
        type: 'array', minItems: 1, maxItems: maxTasks,
        items: {
          type: 'object', additionalProperties: false,
          required: ['task', 'context', 'tools', 'workingObjectKeys', 'maxToolCalls'],
          properties: {
            task: { type: 'string', minLength: 1, maxLength: 1000 },
            context: { type: 'string', maxLength: 2000 },
            tools: strings(MAX_DELEGATED_TOOLS, 100),
            workingObjectKeys: strings(8, 64),
            maxToolCalls: { type: 'integer', minimum: 0, maximum: MAX_DELEGATED_STEPS },
          },
        },
      },
    },
  };
}

export type DelegatedTask = {
  task: string;
  context: string;
  tools: string[];
  workingObjectKeys: string[];
  maxToolCalls: number;
};

export function delegationTool(maxTasks: number, names: string[], nested = false): AiAgentTool {
  return {
    type: 'function', name: DELEGATION_TOOL, strict: true,
    description: 'Delegate independent bounded subtasks in one batch when they benefit from separate reasoning or parallel execution. Provide only relevant context and permitted tools, plus the exact keys the child may access in working_objects. Children cannot mutate CRM records. ' + (nested ? 'A child with the delegation tool may delegate within its inherited scope. ' : 'Children cannot delegate. ') + 'Results include completion status and tool evidence. Synthesize results yourself. Available child tools: ' + names.join(', '),
    parameters: delegationSchema(maxTasks) as Record<string, unknown>,
  };
}

export function parseDelegation(input: Record<string, unknown>, maxTasks: number, names: string[]): DelegatedTask[] {
  assertJsonSchema(input, delegationSchema(maxTasks), 'Delegation');
  const tasks = input.tasks as DelegatedTask[];
  for (const task of tasks) {
    if (!task.task.trim() || task.tools.some((name) => !names.includes(name))) {
      throw new BadRequestException('Delegation contains an invalid task or unavailable child tool');
    }
    if (task.workingObjectKeys.some((key) => !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(key))) {
      throw new BadRequestException('Delegation contains an invalid working object key');
    }
  }
  return tasks;
}

export function costCeiling(inputTokens: number, outputTokens: number, rates: {
  inputCostPerMillionUsd: number;
  outputCostPerMillionUsd: number;
}) {
  return (
    Math.ceil(inputTokens * rates.inputCostPerMillionUsd) +
    Math.ceil(outputTokens * rates.outputCostPerMillionUsd)
  ) / 1_000_000;
}

export type DelegatedResult = {
  child: number;
  status: 'COMPLETED' | 'CLARIFICATION' | 'PARTIAL' | 'FAILED' | 'CANCELLED';
  text?: string;
  evidence: Array<{ tool: string; result: unknown }>;
};
