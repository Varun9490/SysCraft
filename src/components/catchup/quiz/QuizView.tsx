"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Check, ChevronRight, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { MasteryOverview } from "@/components/catchup/quiz/MasteryOverview";
import { cn, DOMAIN_SHORT } from "@/components/catchup/ui/primitives";
import {
  dueCount,
  useCatchUpStore,
} from "@/store/catchup/useCatchUpStore";

export function QuizView() {
  const queue = useCatchUpStore((s) => s.quizQueue);
  const index = useCatchUpStore((s) => s.quizIndex);
  const startQuiz = useCatchUpStore((s) => s.startQuiz);
  const answerQuestion = useCatchUpStore((s) => s.answerQuestion);
  const nextQuestion = useCatchUpStore((s) => s.nextQuestion);
  const due = useCatchUpStore(dueCount);
  const learnedCards = useCatchUpStore(
    (s) => Object.values(s.cards).filter((c) => c.status === "learned").length,
  );
  const canQuiz = learnedCards > 0;

  const [active, setActive] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [answer, setAnswer] = useState<{
    id: string;
    chosenId: string | null;
    confidence: "shaky" | "solid";
  }>({ id: "", chosenId: null, confidence: "solid" });
  const [correctCount, setCorrectCount] = useState(0);

  const question = queue[index];

  // Derive the per-question answer from its id: moving to the next question
  // resets the selection without a setState-in-effect cascading render.
  const current =
    answer.id === question?.id
      ? answer
      : { id: question?.id ?? "", chosenId: null, confidence: "solid" as const };
  const chosenId = current.chosenId;
  const confidence = current.confidence;

  function setChosenId(value: string | null) {
    setAnswer({ id: question?.id ?? "", chosenId: value, confidence });
  }
  function setConfidence(value: "shaky" | "solid") {
    setAnswer({ id: question?.id ?? "", chosenId, confidence: value });
  }

  function begin() {
    setCorrectCount(0);
    setCompleted(false);
    setActive(true);
    startQuiz(8);
  }

  const correct = chosenId === question?.correctOptionId;
  const explanation = correct
    ? (question?.explanation ?? "")
    : (question?.wrongExplanations[chosenId ?? ""] ?? question?.explanation ?? "");

  if (!active || !question) {
    return (
      <div className="cu-no-scrollbar h-full overflow-y-auto px-4 pb-8 pt-5">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-surface))] p-5"
        >
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-[rgb(var(--cu-accent))]" />
            <span className="cu-mono text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
              Active recall
            </span>
          </div>
          <h2 className="mt-3 text-[23px] font-semibold tracking-[-0.02em]">
            Make it stick.
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-[rgb(var(--cu-text-2))]">
            Short, scenario-driven questions pulled from the articles you marked learned. Every
            answer reshapes when that concept comes back — 1, 3, 7, then 14 days.
          </p>
          {due > 0 && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-[rgb(var(--cu-accent)/0.10)] px-3 py-1.5 text-[11px] font-medium text-[rgb(var(--cu-accent))]">
              {due} concept{due === 1 ? "" : "s"} due right now
            </p>
          )}
          <button
            type="button"
            onClick={begin}
            disabled={!canQuiz}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[rgb(var(--cu-accent))] px-5 py-3.5 text-[13px] font-semibold text-[rgb(var(--cu-bg))] disabled:opacity-40 active:scale-[0.98]"
          >
            <Sparkles size={15} /> {completed ? "Start another round" : "Start a revision round"}
          </button>
          {!canQuiz && (
            <p className="mt-2 text-center text-[10px] text-[rgb(var(--cu-text-3))]">
              Learn a card first to populate your question pool.
            </p>
          )}
        </motion.div>

        <div className="mt-6">
          <MasteryOverview />
        </div>
      </div>
    );
  }

  if (completed) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
        <motion.div
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 20 }}
          className="flex h-20 w-20 items-center justify-center rounded-full border border-[rgb(var(--cu-accent)/0.4)] bg-[rgb(var(--cu-accent)/0.1)] text-[rgb(var(--cu-accent))]"
        >
          <Check size={36} strokeWidth={1.6} />
        </motion.div>
        <p className="cu-mono mt-6 text-[10px] font-semibold uppercase tracking-[0.2em] text-[rgb(var(--cu-accent))]">
          Round complete
        </p>
        <h2 className="mt-2 text-[25px] font-semibold tracking-[-0.02em]">
          {correctCount}/{queue.length} recalled cleanly
        </h2>
        <p className="mt-2 max-w-[280px] text-[13px] leading-relaxed text-[rgb(var(--cu-text-2))]">
          Shaky concepts were rescheduled sooner. Solid ones will resurface after a longer gap.
        </p>
        <button
          type="button"
          onClick={() => setActive(false)}
          className="mt-8 rounded-xl border border-[rgb(var(--cu-line)/0.1)] px-6 py-3 text-[12px] font-semibold text-[rgb(var(--cu-text-2))]"
        >
          See mastery overview
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-4 pb-2 pt-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActive(false)}
            aria-label="End quiz"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[rgb(var(--cu-line)/0.1)] text-[rgb(var(--cu-text-2))]"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="flex-1">
            <p className="text-[11px] font-medium text-[rgb(var(--cu-text-2))]">
              Question {index + 1} of {queue.length}
            </p>
            <div className="mt-1.5 flex gap-1">
              {queue.map((_, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-[3px] flex-1 rounded-full",
                    i < index
                      ? "bg-[rgb(var(--cu-accent)/0.45)]"
                      : i === index
                        ? "bg-[rgb(var(--cu-accent))]"
                        : "bg-[rgb(var(--cu-line)/0.1)]",
                  )}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="cu-no-scrollbar min-h-0 flex-1 overflow-y-auto px-4">
        <AnimatePresence mode="wait">
          <motion.div
            key={question.id}
            initial={{ opacity: 0, x: 34 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -34 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="pb-4"
          >
            <span className="cu-mono inline-block rounded-full bg-[rgb(var(--cu-accent)/0.1)] px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-[rgb(var(--cu-accent))]">
              {DOMAIN_SHORT[question.domain]}
            </span>
            <p className="mt-2 text-[10px] text-[rgb(var(--cu-text-3))]">
              {question.concept}
            </p>
            <h3 className="mt-3 text-[17px] font-semibold leading-snug tracking-[-0.01em]">
              {question.scenario}
            </h3>

            <div className="mt-5 space-y-2">
              {question.options.map((opt) => {
                const isChosen = chosenId === opt.id;
                const isCorrect = opt.id === question.correctOptionId;
                const showState = chosenId !== null;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={showState}
                    onClick={() => setChosenId(opt.id)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left text-[12px] leading-relaxed transition-colors",
                      !showState &&
                        "border-[rgb(var(--cu-line)/0.09)] bg-[rgb(var(--cu-surface))] hover:border-[rgb(var(--cu-accent)/0.3)]",
                      showState && isCorrect &&
                        "border-[rgb(var(--cu-accent)/0.5)] bg-[rgb(var(--cu-accent)/0.10)] text-[rgb(var(--cu-text))]",
                      showState && isChosen && !isCorrect &&
                        "border-[rgb(var(--cu-danger)/0.45)] bg-[rgb(var(--cu-danger)/0.08)]",
                      showState && !isChosen && !isCorrect && "opacity-45",
                    )}
                  >
                    <span className="cu-mono mt-0.5 text-[10px] font-bold text-[rgb(var(--cu-text-3))]">
                      {opt.id.toUpperCase()}
                    </span>
                    <span className="flex-1">{opt.text}</span>
                    {showState && isCorrect && (
                      <Check size={14} className="mt-0.5 shrink-0 text-[rgb(var(--cu-accent))]" />
                    )}
                    {showState && isChosen && !isCorrect && (
                      <X size={14} className="mt-0.5 shrink-0 text-[rgb(var(--cu-danger))]" />
                    )}
                  </button>
                );
              })}
            </div>

            <AnimatePresence>
              {chosenId !== null && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    "mt-4 rounded-xl border p-3.5",
                    correct
                      ? "border-[rgb(var(--cu-accent)/0.25)] bg-[rgb(var(--cu-accent)/0.06)]"
                      : "border-[rgb(var(--cu-danger)/0.25)] bg-[rgb(var(--cu-danger)/0.05)]",
                  )}
                >
                  <p
                    className={cn(
                      "cu-mono text-[9px] font-bold uppercase tracking-[0.16em]",
                      correct
                        ? "text-[rgb(var(--cu-accent))]"
                        : "text-[rgb(var(--cu-danger))]",
                    )}
                  >
                    {correct ? "Correct" : "Not quite"}
                  </p>
                  <p className="mt-2 text-[12px] leading-relaxed text-[rgb(var(--cu-text-2))]">
                    {explanation}
                  </p>
                  {correct && (
                    <p className="mt-2 text-[11px] leading-relaxed text-[rgb(var(--cu-text-3))]">
                      {question.explanation}
                    </p>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </AnimatePresence>
      </div>

      {chosenId !== null && (
        <div className="cu-safe-bottom shrink-0 border-t border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-bg)/0.94)] px-4 py-3 backdrop-blur-xl">
          <p className="mb-2 text-center text-[10px] text-[rgb(var(--cu-text-3))]">
            How certain were you before checking?
          </p>
          <div className="flex gap-2">
            {(["shaky", "solid"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setConfidence(c)}
                className={cn(
                  "flex-1 rounded-lg border py-2 text-[11px] font-semibold capitalize transition-colors",
                  confidence === c
                    ? "border-[rgb(var(--cu-accent)/0.45)] bg-[rgb(var(--cu-accent)/0.12)] text-[rgb(var(--cu-accent))]"
                    : "border-[rgb(var(--cu-line)/0.1)] text-[rgb(var(--cu-text-3))]",
                )}
              >
                {c}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              const result = answerQuestion(question, chosenId, confidence);
              if (result.correct) setCorrectCount((n) => n + 1);
              if (index >= queue.length - 1) {
                setChosenId(null);
                setCompleted(true);
              } else {
                nextQuestion();
              }
            }}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-[rgb(var(--cu-accent))] px-4 py-3 text-[12px] font-semibold text-[rgb(var(--cu-bg))]"
          >
            {index === queue.length - 1 ? "Finish round" : "Next question"}
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
