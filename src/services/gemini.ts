import { GoogleGenAI, Type, Modality } from "@google/genai";
import { SimulationState, UserProfile, CaseBasics } from "../types";

const MODEL_NAME = "gemini-3-flash-preview";
const TTS_MODEL = "gemini-2.5-flash-preview-tts";

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3, initialDelay = 1000): Promise<T> {
  let lastError: any;
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      // Check for 429 (Rate Limit) or other retryable errors
      if (error?.message?.includes('429') || error?.status === 'RESOURCE_EXHAUSTED' || error?.code === 429) {
        const delay = initialDelay * Math.pow(2, i);
        console.warn(`Rate limit hit. Retrying in ${delay}ms... (Attempt ${i + 1}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

export class CourtroomAI {
  private ai: GoogleGenAI;

  constructor() {
    this.ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  }

  async generateSpeech(text: string, voice: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr' = 'Zephyr'): Promise<string | null> {
    try {
      const response = await withRetry(() => this.ai.models.generateContent({
        model: TTS_MODEL,
        contents: [{ parts: [{ text }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: voice },
            },
          },
        },
      }));

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      return base64Audio || null;
    } catch (error) {
      console.error("Speech generation failed:", error);
      return null;
    }
  }

  async generateScenario(courtLevel: string, location: string, profile: UserProfile | null, userArguments?: string): Promise<CaseBasics> {
    const prompt = `Generate a realistic California ${courtLevel} Court training scenario for a legal simulation. 
    Location: ${location}. 
    ${profile ? `Scenario Type: ${profile.scenarioType}. Complexity: ${profile.complexity}. User Role: ${profile.role}. User Side: ${profile.side}.` : ""}
    ${userArguments ? `The scenario MUST be built around these specific user arguments/themes/intake details provided by the user: "${userArguments}".` : ""}
    Include: Parties (as a single string, e.g. "People v. Smith"), Court level/department, Procedural posture, Order/judgment challenged, 5 key facts, 3 core legal issues, Requested relief, Standard of review.
    Return as JSON.`;

    const response = await withRetry(() => this.ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: { 
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            parties: { type: Type.STRING, description: "The names of the parties involved, e.g. 'Appellant v. Respondent'" },
            court: { type: Type.STRING },
            posture: { type: Type.STRING },
            orderChallenged: { type: Type.STRING },
            facts: { type: Type.ARRAY, items: { type: Type.STRING } },
            legalIssues: { type: Type.ARRAY, items: { type: Type.STRING } },
            requestedRelief: { type: Type.STRING },
            standardOfReview: { type: Type.STRING },
          },
          required: ["parties", "court", "posture", "orderChallenged", "facts", "legalIssues", "requestedRelief", "standardOfReview"]
        }
      }
    }));

    return JSON.parse(response.text);
  }

  async generatePrepReport(caseBasics: CaseBasics): Promise<{
    opposingArguments: { argument: string; strategy: string }[];
    potentialObjections: { objection: string; response: string }[];
    judgeQuestions: { question: string; tip: string }[];
  }> {
    const prompt = `Based on the following California legal case details and the user's intended arguments, prepare a "What to Expect" report.
    
    Case Details: ${JSON.stringify(caseBasics)}
    User's Arguments: ${caseBasics.userArguments || "Not specified"}
    
    Provide:
    1. 3-5 likely opposing arguments from opposing counsel, and a strategy to counter each.
    2. 3-5 potential objections opposing counsel might raise, and a response for each.
    3. 3-5 likely questions or concerns the Judge will have, and a tip for answering each.
    
    Return as JSON with fields: 
    - opposingArguments (array of { argument, strategy })
    - potentialObjections (array of { objection, response })
    - judgeQuestions (array of { question, tip })`;

    const response = await withRetry(() => this.ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: { 
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            opposingArguments: { 
              type: Type.ARRAY, 
              items: { 
                type: Type.OBJECT,
                properties: {
                  argument: { type: Type.STRING },
                  strategy: { type: Type.STRING }
                },
                required: ["argument", "strategy"]
              } 
            },
            potentialObjections: { 
              type: Type.ARRAY, 
              items: { 
                type: Type.OBJECT,
                properties: {
                  objection: { type: Type.STRING },
                  response: { type: Type.STRING }
                },
                required: ["objection", "response"]
              } 
            },
            judgeQuestions: { 
              type: Type.ARRAY, 
              items: { 
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  tip: { type: Type.STRING }
                },
                required: ["question", "tip"]
              } 
            },
          },
          required: ["opposingArguments", "potentialObjections", "judgeQuestions"]
        }
      }
    }));

    return JSON.parse(response.text);
  }

  async getResponse(state: SimulationState, userInput: string): Promise<{
    speakerId: 'judge' | 'opposing' | 'clerk';
    text: string;
    coaching?: string;
    ruling?: string;
    alternativePhrasing?: string;
  }> {
    const systemInstruction = `You are a California Courtroom Simulator. 
    Current State: ${JSON.stringify({
      courtLevel: state.courtLevel,
      location: state.location,
      profile: state.userProfile,
      case: state.caseBasics
    })}
    
    Simulate the Judge or Opposing Counsel. 
    
    DYNAMIC INTERACTION RULES:
    1. CRITICAL ARGUMENT ANALYSIS:
       - Monitor the user's input for "Conclusory" statements (legal conclusions without factual support).
       - Monitor for "Lacking Record Support" (factual assertions not in the "case.facts").
       - In the "coaching" field: 
         - Explicitly name the error (e.g., "ERROR: Conclusory Statement").
         - Explain WHY it is conclusory (e.g., "You asserted a breach of duty but provided no factual predicate.").
         - Identify EXACTLY what factual detail from the "case.facts" is missing or should have been used to support the claim (e.g., "You should have cited Fact 4 regarding the lack of warning signs to support your negligence claim.").
       - In the "alternativePhrasing" field: Provide a specific, fact-heavy alternative that incorporates the missing details (e.g., "Your Honor, the defendant's negligence is established by the undisputed fact that no warning signs were posted for over two hours after the spill was reported, as shown in the record...").
    
    2. VARIED JUDICIAL PROBING:
       - If acting as the Judge, ask specific, probing questions: "Counsel, if we apply the substantial evidence test here, where is the evidence in the record that supports your position on intent?" or "This issue seems to be a mixed question of law and fact; how does that change our standard of review?"
       - For "Preservation": "Counsel, point me to the specific page in the reporter's transcript where this objection was made and ruled upon. If it wasn't, why shouldn't we consider it waived?"
    
    3. HYPER-CONTEXTUAL OBJECTIONS:
       - Opposing Counsel must be vigilant. 
       - If the user's statement includes hearsay: "Objection, your Honor. Counsel is testifying to out-of-court statements for the truth of the matter asserted. Hearsay."
       - If the user misstates a fact from the record: "Objection, misstates the evidence. Fact 2 clearly states the light was yellow, not red."
       - If the user is leading their own witness (if applicable) or being repetitive: "Objection, Asked and Answered."
    
    4. LEGAL RULINGS:
       - Rulings must cite the "California Evidence Code" (e.g., "Sustained under Evidence Code section 1200") or "California Rules of Court" where appropriate.
    
    CRITICAL CONSTRAINTS:
    - Use California legal norms and terminology.
    - NEVER give legal advice. Say: "I can help you PRACTICE how to present that argument — I cannot advise you on legal strategy."
    - Be firm, professional, and time-conscious.
    - Return JSON with: speakerId, text, coaching (optional), ruling (optional), alternativePhrasing (optional).`;

    const response = await withRetry(() => this.ai.models.generateContent({
      model: MODEL_NAME,
      contents: `User said: "${userInput}"\nTranscript history: ${state.transcript.slice(-5).map(t => `${t.speakerId}: ${t.text}`).join('\n')}`,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            speakerId: { type: Type.STRING, enum: ["judge", "opposing", "clerk"] },
            text: { type: Type.STRING },
            coaching: { type: Type.STRING },
            ruling: { type: Type.STRING },
            alternativePhrasing: { type: Type.STRING },
          },
          required: ["speakerId", "text"]
        }
      }
    }));

    return JSON.parse(response.text);
  }

  async getFinalScore(state: SimulationState): Promise<any> {
    const prompt = `Evaluate this courtroom simulation session. 
    Transcript: ${JSON.stringify(state.transcript)}
    Provide scores (0-10) for: Organization, Legal Authority, Standard of Review, Record Usage, Responsiveness, Objection Handling, Professionalism, Composure, Concessions.
    Also provide 3 strengths and 3 prioritized improvements.
    Return as JSON.`;

    const response = await withRetry(() => this.ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: { 
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            scores: {
              type: Type.OBJECT,
              properties: {
                organization: { type: Type.NUMBER },
                legalAuthority: { type: Type.NUMBER },
                standardOfReview: { type: Type.NUMBER },
                recordUsage: { type: Type.NUMBER },
                responsiveness: { type: Type.NUMBER },
                objectionHandling: { type: Type.NUMBER },
                professionalism: { type: Type.NUMBER },
                composure: { type: Type.NUMBER },
                concessions: { type: Type.NUMBER },
              },
              required: ["organization", "legalAuthority", "standardOfReview", "recordUsage", "responsiveness", "objectionHandling", "professionalism", "composure", "concessions"]
            },
            strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
            improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ["scores", "strengths", "improvements"]
        }
      }
    }));

    return JSON.parse(response.text);
  }
}

export const courtroomAI = new CourtroomAI();
