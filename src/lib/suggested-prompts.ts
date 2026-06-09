/** General-purpose starter prompts for the chat landing page. */
export const SUGGESTION_POOL: string[] = [
  "What are some easy weeknight dinner ideas?",
  "How can I get better sleep on a normal schedule?",
  "Help me plan a simple weekend trip without spending too much",
  "Explain how credit scores work in plain language",
  "What should I check when buying a used car?",
  "Give me tips for keeping my home more organized",
  "How can I start being more active if I rarely exercise?",
  "What are thoughtful gift ideas when I am not sure what they like?",
  "Help me write a short polite email to my manager",
  "How do I make a basic budget when money feels tight?",
  "What are fun things to do at home on a rainy day?",
  "Explain the difference between weather and climate simply",
  "How can I cut down on phone time without feeling restless?",
  "What are healthy snacks I can bring to work or school?",
  "Help me understand the main lines on my utility bill",
  "How can I meet people after moving to a new place?",
  "What should I remember to pack for a beach trip?",
  "Give me a few easy conversation starters for a social event",
  "How can I try a new hobby without buying a lot of gear?",
  "What are simple signs I might be dehydrated?",
  "Help me plan a small birthday get-together at home",
  "What should a first-time tax filer know in broad terms?",
  "What houseplants are forgiving for beginners?",
  "How can I calm my nerves before a presentation or interview?",
  "Suggest a few movies that work for different ages at family night",
  "Help me brainstorm name ideas for a new pet",
  "How should I clean a fresh spill on carpet or upholstery?",
  "What are good questions to ask when someone offers me a job?",
  "How can I build a habit of taking medication on time?",
  "Explain mortgage refinancing in simple terms",
  "What kinds of free activities are common in most towns?",
  "Help me write a sincere thank-you message",
  "How can I ask my phone or internet provider for a better deal?",
  "What should I know before adopting a dog or cat?",
  "Give me tips for flying or driving long distances with kids",
  "How can I spend less at the grocery store without feeling deprived?",
  "What is a realistic morning routine for someone who is always busy?",
  "Help me read a nutrition label without jargon",
  "How do I quiet a squeaky door hinge?",
  "What are kind ways to say no to an invitation?",
  "How can I make a living room or bedroom feel cozier?",
  "I want to read more—where could I start?",
  "Help me think through renting versus buying a home at a high level",
  "What are practical safety tips for walking alone at night?",
  "What does burnout feel like and what small steps help?",
  "How can I teach a child about saving and spending?",
  "Give me ideas for a low-key date night at home",
  "How could I start composting food scraps in a small space?",
  "What are sensible first steps if I lock my keys in the car?",
  "Help me sketch a simple meal plan for the week ahead",
];

export function pickRandomSuggestions(pool: readonly string[], count: number): string[] {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}
