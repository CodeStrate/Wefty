import type { TranscriptDecision } from "../../shared/types.js";
import { isRecord, str } from "../util.js";

/** One question's parts. Agents name these differently, so each reader maps its own fields here. */
export interface QuestionFields {
  question?: unknown;
  header?: unknown;
  multiSelect?: unknown;
  /** Labels, or { label, description }. */
  options?: unknown;
}

/**
 * An agent's multiple-choice questions in the shared shape, all unanswered. By default a question's
 * fields are named question, header, multiSelect and options; pass `fields` to map other names.
 */
export function readDecisions(
  questions: unknown,
  fields: (item: Record<string, unknown>) => QuestionFields = (item) => item,
): TranscriptDecision[] | undefined {
  const items = Array.isArray(questions) ? questions.filter(isRecord) : [];
  const decisions = items.flatMap((item): TranscriptDecision[] => {
    const raw = fields(item);
    const question = str(raw.question);
    if (!question) return [];
    const options = Array.isArray(raw.options) ? raw.options : [];
    return [
      {
        questionHeader: str(raw.header),
        question,
        multiSelect: raw.multiSelect === true,
        questionOptions: options.flatMap((option) => {
          const label = isRecord(option) ? str(option.label) : str(option);
          if (!label) return [];
          const description = isRecord(option) ? str(option.description) : null;
          return [{ label, description, chosen: false }];
        }),
        userAnswer: null,
      },
    ];
  });
  return decisions.length > 0 ? decisions : undefined;
}

/**
 * Records your answer and marks the options you chose. `picked` is the chosen labels when the agent
 * stores them separately; otherwise the answer is a label, or for multi-select the labels joined
 * with ", ". An answer that matches no label was typed in your own words.
 */
export function answerDecision(decision: TranscriptDecision, answer: string, picked?: string[]) {
  decision.userAnswer = answer;
  const labels = picked ?? (decision.multiSelect ? answer.split(", ") : [answer]);
  const chosen = new Set(labels.map((label) => label.trim().toLowerCase()));
  for (const option of decision.questionOptions)
    option.chosen = chosen.has(option.label.toLowerCase());
}
