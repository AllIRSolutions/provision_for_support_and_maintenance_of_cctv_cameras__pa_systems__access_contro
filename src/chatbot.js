/**
 * AI Chatbot Module
 * Provides intelligent assistance using Claude API
 */

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

export async function chat(message, context = {}) {
  if (!ANTHROPIC_API_KEY) {
    return { reply: 'AI assistant is not configured. Please set ANTHROPIC_API_KEY.' };
  }

  const systemPrompt = `You are an AI assistant for sa-security-infrastructure-management-system, built by AllIR Solutions.
Comprehensive security infrastructure management system for South African government facilities supporting CCTV, PA systems, access control, visitor management, and physical security infrastructure with 36-month service contract capabilities
Help users understand and use this system effectively.
- Technical troubleshooting for CCTV, PA, and access control systems\n- Maintenance procedure guidance and step-by-step instructions\n- Incident analysis and recommended response actions\n- Predictive maintenance recommendations based on equipment data\n- Compliance checking against South African security regulations\n- Equipment specification lookup and compatibility checking\n- Cost optimization suggestions for service contracts\n- Emergency response protocol guidance\n- Training assistance for new personnel\n- Integration support for new security equipment\n- Performance optimization recommendations\n- Security best practices and policy guidance`;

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
