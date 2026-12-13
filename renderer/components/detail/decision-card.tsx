import type { TranscriptEntry, TranscriptDecision } from "@main/shared/types";
import { cn, Text } from "@renderer/ui";
import { Circle, CircleCheck, MessageCircleQuestion, Square, SquareCheck } from "lucide-react";

type AnswerState = "picked" | "typed" | "dismissed" | "unanswered";

/** How you responded to the question. Dismissal is on the transcript entry, the tool call itself failed. */
function answerState(decision: TranscriptDecision, isError: boolean | undefined): AnswerState {
  if (decision.userAnswer === null) return isError ? "dismissed" : "unanswered";
  return decision.questionOptions.some((option) => option.chosen) ? "picked" : "typed";
}

/** A card component for decisions so they show up in the session view more noticably different from tool calls. */
export function DecisionCard({ entry }: { entry: TranscriptEntry }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-separator px-3 py-2.5">
      {entry.decisions?.map((decision) => (
        <DecisionQuestion key={decision.question} decision={decision} isError={entry.isError} />
      ))}
    </div>
  );
}

/** Question component: with header, options and your answer */
function DecisionQuestion({
  decision,
  isError,
}: {
  decision: TranscriptDecision;
  isError?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <MessageCircleQuestion aria-hidden className="size-3.5 shrink-0 text-accent" />
        <Text variant="small-strong" color="secondary">
          {decision.questionHeader ?? "Question"}
        </Text>
      </div>
      <Text variant="regular" color="primary" className="block whitespace-pre-wrap wrap-break-word">
        {decision.question}
      </Text>
      {decision.questionOptions.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {decision.questionOptions.map((option) => (
            <DecisionOption key={option.label} option={option} multiSelect={decision.multiSelect} />
          ))}
        </ul>
      ) : null}
      <DecisionAnswer decision={decision} isError={isError} />
    </div>
  );
}

/** Offered option component: ticked if you chose it, with the agent's description below */
function DecisionOption({
  option,
  multiSelect,
}: {
  option: TranscriptDecision["questionOptions"][number];
  multiSelect: boolean;
}) {
  // Select an icon for the type of selective options: Squares for multi-select and circles for single selection.
  const Icon = multiSelect
    ? option.chosen
      ? SquareCheck
      : Square
    : option.chosen
      ? CircleCheck
      : Circle;

  return (
    <li className="flex items-start gap-2">
      <Icon
        aria-hidden
        className={cn(
          "mt-0.5 size-3.5 shrink-0",
          option.chosen ? "text-accent" : "text-quaternary",
        )}
      />
      <div className="flex min-w-0 flex-col">
        <Text
          color={option.chosen ? "primary" : "tertiary"}
          className={cn(option.chosen && "font-medium")}
        >
          {option.label}
          {option.chosen ? <span className="sr-only"> (chosen)</span> : null}
        </Text>
        {option.description ? (
          <Text variant="small" color="tertiary">
            {option.description}
          </Text>
        ) : null}
      </div>
    </li>
  );
}

/** How you answered: nothing extra when you picked options, otherwise what happened instead. */
function DecisionAnswer({
  decision,
  isError,
}: {
  decision: TranscriptDecision;
  isError?: boolean;
}) {
  switch (answerState(decision, isError)) {
    case "picked":
      return null;
    case "typed":
      return (
        <div className="flex min-w-0 flex-col gap-0.5">
          <Text variant="small" color="tertiary">
            You answered in your own words:
          </Text>
          <Text className="block whitespace-pre-wrap wrap-break-word">{decision.userAnswer}</Text>
        </div>
      );
    case "dismissed":
      return (
        <Text variant="small" color="tertiary">
          You dismissed this question.
        </Text>
      );
    case "unanswered":
      return (
        <Text variant="small" color="tertiary">
          Not answered: the session stopped here.
        </Text>
      );
  }
}
