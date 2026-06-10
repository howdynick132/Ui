import type { User } from "@prisma/client";

function creativityTemperature(creativity: string): number {
  if (creativity === "precise") return 0.3;
  if (creativity === "creative") return 0.9;
  return 0.6;
}

export function userCreativityTemperature(user: User): number {
  return creativityTemperature(user.creativity ?? "balanced");
}

export function buildUserPreferenceAddendum(user: User): string | null {
  const lines: string[] = [];

  const name = user.assistantName?.trim();
  if (name) lines.push(`Your name is ${name}.`);

  const style = user.responseStyle ?? "friendly";
  const styleMap: Record<string, string> = {
    friendly: "Use a warm, approachable tone.",
    direct: "Be direct and get to the point without unnecessary filler.",
    simple: "Use plain, simple language suitable for any reader.",
    professional: "Use a polished, professional tone.",
  };
  if (styleMap[style]) lines.push(styleMap[style]);

  const length = user.answerLength ?? "balanced";
  const lengthMap: Record<string, string> = {
    short: "Keep answers concise unless the user asks for more detail.",
    balanced: "Use a balanced answer length — enough detail without rambling.",
    detailed: "Provide thorough, detailed answers when helpful.",
  };
  if (lengthMap[length]) lines.push(lengthMap[length]);

  const explain = user.explainLevel ?? "normal";
  const explainMap: Record<string, string> = {
    simple: "Explain concepts simply, as if to someone new to the topic.",
    normal: "Explain at a normal level of depth.",
    advanced: "You may use technical depth when it helps the user.",
  };
  if (explainMap[explain]) lines.push(explainMap[explain]);

  const creativity = user.creativity ?? "balanced";
  const creativityMap: Record<string, string> = {
    precise: "Favor accuracy and precision over creative speculation.",
    balanced: "Balance creativity with factual accuracy.",
    creative: "You may be more creative and exploratory when appropriate.",
  };
  if (creativityMap[creativity]) lines.push(creativityMap[creativity]);

  const followUp = user.askFollowUpQuestions ?? "only_when_needed";
  const followMap: Record<string, string> = {
    often: "When useful, ask clarifying follow-up questions.",
    only_when_needed: "Ask follow-up questions only when needed to answer well.",
    rarely: "Avoid follow-up questions unless absolutely necessary.",
  };
  if (followMap[followUp]) lines.push(followMap[followUp]);

  if (user.avoidTechnicalWords) {
    lines.push("Avoid jargon and technical words unless the user clearly wants them.");
  }
  if (user.summarizeLongAnswers) {
    lines.push("For longer answers, start with a brief summary at the top, then expand.");
  }

  if (lines.length === 0) return null;
  return lines.join("\n");
}
