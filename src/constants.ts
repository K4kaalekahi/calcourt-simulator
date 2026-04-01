import { Speaker } from './types';

export const SPEAKERS: Record<string, Speaker> = {
  judge: {
    id: 'judge',
    name: 'THE COURT',
    role: 'Judge',
    color: 'text-blue-900',
    voiceSettings: { pitch: 0.7, rate: 0.85, lang: 'en-US' }
  },
  opposing: {
    id: 'opposing',
    name: 'OPPOSING COUNSEL',
    role: 'Opponent',
    color: 'text-red-900',
    voiceSettings: { pitch: 1.0, rate: 1.05, lang: 'en-US' }
  },
  clerk: {
    id: 'clerk',
    name: 'CLERK',
    role: 'Clerk',
    color: 'text-gray-600',
    voiceSettings: { pitch: 0.9, rate: 0.9, lang: 'en-US' }
  },
  coach: {
    id: 'coach',
    name: 'COACH',
    role: 'Trainer',
    color: 'text-amber-700',
    voiceSettings: { pitch: 1.1, rate: 0.95, lang: 'en-US' }
  },
  user: {
    id: 'user',
    name: 'COUNSEL',
    role: 'User',
    color: 'text-emerald-900',
    voiceSettings: { pitch: 1.0, rate: 1.0, lang: 'en-US' }
  }
};

export const CA_COUNTIES = [
  "Los Angeles", "San Diego", "Orange", "Riverside", "San Bernardino",
  "Santa Clara", "Alameda", "Sacramento", "Contra Costa", "Fresno"
];

export const APPELLATE_DISTRICTS = [
  "First District (San Francisco)",
  "Second District (Los Angeles)",
  "Third District (Sacramento)",
  "Fourth District (San Diego/Riverside/Santa Ana)",
  "Fifth District (Fresno)",
  "Sixth District (San Jose)"
];

export const SCENARIO_TYPES = [
  'Oral Argument', 'Motion Hearing', 'Evidentiary Hearing', 
  'Settlement Conference', 'Appellate Argument', 'Demurrer', 
  'Summary Judgment', 'Suppression Hearing'
];

export const COMPLEXITY_LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];

export const DISCLAIMER_TEXT = `TRAINING SIMULATOR ONLY — NOT LEGAL ADVICE. Verify all rules, statutes, and case law with current authorities and consult licensed counsel.`;

export const BOUNDARY_STATEMENT = `I can help you PRACTICE how to present that argument — I cannot advise you on legal strategy.`;

export const COMMON_OBJECTIONS = [
  { label: "Relevance", code: "Evid. Code § 350", description: "Evidence must be relevant to be admissible." },
  { label: "Hearsay", code: "Evid. Code § 1200", description: "Out-of-court statement offered for the truth of the matter." },
  { label: "Leading", code: "Evid. Code § 767", description: "Suggesting the answer in the question (on direct)." },
  { label: "Compound", code: "Evid. Code § 765", description: "Asking multiple questions at once." },
  { label: "Argumentative", code: "Evid. Code § 765", description: "Question designed to argue with the witness." },
  { label: "Speculation", code: "Evid. Code § 702", description: "Witness is guessing, not testifying to personal knowledge." },
  { label: "Foundation", code: "Evid. Code § 403", description: "Preliminary facts not established." },
  { label: "Vague", code: "Evid. Code § 765", description: "Question is unclear or ambiguous." },
  { label: "Narrative", code: "Evid. Code § 765", description: "Question calls for a long, unstructured story." },
  { label: "Assumes Facts", code: "Evid. Code § 765", description: "Assumes facts not in evidence." }
];

export const RESPONSE_TIPS = {
  objection: [
    { label: "Explain Relevance", text: "Your Honor, this is relevant because it goes to the witness's [motive/intent/credibility]..." },
    { label: "Hearsay Exception", text: "I'm not offering it for the truth, but to show [effect on listener/state of mind]..." },
    { label: "Offer to Rephrase", text: "May I rephrase the question, your Honor?" },
    { label: "Foundation Check", text: "The foundation was laid when the witness testified that [fact]..." },
  ],
  judge: [
    { label: "Standard of Review", text: "Respectfully, the standard of review here is [Abuse of Discretion/De Novo]..." },
    { label: "Cite Record", text: "The record at page [number], line [number] clearly establishes..." },
    { label: "Request Ruling", text: "I request a ruling on my objection, your Honor." },
    { label: "Direct Answer", text: "Yes, your Honor. To answer your question directly..." },
    { label: "Distinguish Case", text: "Your Honor, that case is distinguishable because..." }
  ],
  general: [
    { label: "Request Clarification", text: "Request clarification, your Honor." },
    { label: "Concede Point", text: "I concede that point, your Honor." },
    { label: "Move On", text: "Moving on to my next point, your Honor..." }
  ]
};
