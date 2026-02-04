import { GoogleGenAI } from "@google/genai";
import { ChatMessage } from "../types";

// Initialize the Gemini AI client
// Note: We use process.env.API_KEY as strictly required by the guidelines.
// In a real generic public web app, this might be proxied, but for this specific instruction set,
// we rely on the environment variable injection.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const summarizeConversation = async (messages: ChatMessage[]): Promise<string> => {
  try {
    // Format messages for the prompt
    const transcript = messages
      .slice(0, 50) // Analyze last 50 messages
      .map(m => `${m.author.name}: ${m.message}`)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `You are a helpful assistant in a developer chat room. 
      Summarize the following conversation transcript in a concise, bullet-point format. 
      Highlight any technical decisions or open questions.
      
      Transcript:
      ${transcript}`,
    });

    return response.text || "No summary available.";
  } catch (error) {
    console.error("Gemini Summary Error:", error);
    return "Failed to generate summary. Please check your API configuration.";
  }
};

export const suggestReply = async (messages: ChatMessage[]): Promise<string[]> => {
  try {
     const transcript = messages
      .slice(0, 10)
      .map(m => `${m.author.name}: ${m.message}`)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Based on the last few messages in this developer chat, suggest 3 short, relevant, and professional replies I could send.
      Return ONLY the 3 replies separated by a pipe character (|). Do not include numbering or labels.
      
      Transcript:
      ${transcript}`,
    });
    
    const text = response.text || "";
    return text.split('|').map(s => s.trim()).filter(s => s.length > 0);

  } catch (error) {
    console.error("Gemini Suggestion Error:", error);
    return [];
  }
}
