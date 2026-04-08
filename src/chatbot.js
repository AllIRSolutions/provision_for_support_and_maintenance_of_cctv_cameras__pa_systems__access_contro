/**
 * AI Chatbot Module
 * Provides intelligent assistance using Claude API
 */

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

export async function chat(message, context = {}) {
  if (!ANTHROPIC_API_KEY) {
    return { reply: 'AI assistant is not configured. Please set ANTHROPIC_API_KEY.' };
  }

  const systemPrompt = `You are an AI assistant for sa-gov-security-management-system, built by AllIR Solutions.
Comprehensive security infrastructure support and maintenance platform for South African government facilities, managing CCTV cameras, PA systems, access control software, visitor management, and physical security infrastructure with AI-powered monitoring and maintenance scheduling
Help users understand and use this system effectively.
- Troubleshoot CCTV camera issues and provide step-by-step repair guidance\n- Diagnose PA system problems and recommend solutions\n- Analyze access control logs for security anomalies\n- Predict equipment failure and suggest preventive maintenance\n- Generate compliance reports and answer regulatory questions\n- Provide emergency response procedures and protocols\n- Assist with visitor management policies and procedures\n- Guide users through system configuration changes\n- Analyze security incident patterns and trends\n- Recommend optimization strategies for security infrastructure\n- Provide training guidance for new system features\n- Answer questions about government security standards and best practices`;

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: message }],
      }),
    });

    const data = await res.json();
    return { reply: data.content?.[0]?.text || 'Sorry, I could not process that.' };
  } catch (e) {
    return { reply: `AI error: ${e.message}` };
  }
}
