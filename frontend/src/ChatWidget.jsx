import { useState } from 'react'

export default function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [messages, setMessages] = useState([
    {
      id: 1,
      role: 'assistant',
      text: 'Ask about the AQI trend, dominant pollutant, or historical conditions.',
    },
  ])

  async function handleSend(e) {
    e.preventDefault()
    const trimmed = input.trim()
    if (!trimmed || loading) return

    const userMessage = { id: Date.now(), role: 'user', text: trimmed }
    const pendingId = Date.now() + 1
    setMessages((prev) => [...prev, userMessage, { id: pendingId, role: 'assistant', text: 'Thinking…' }])
    setInput('')
    setLoading(true)

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed }),
      })
      const data = await res.json()
      const reply = data.reply || 'I could not generate an answer.'
      setMessages((prev) => prev.map((msg) => msg.id === pendingId ? { ...msg, text: reply } : msg))
    } catch (error) {
      setMessages((prev) => prev.map((msg) =>
        msg.id === pendingId
          ? { ...msg, text: 'The AI chat service is temporarily unavailable.' }
          : msg
      ))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="chat-widget">
      {!isOpen ? (
        <button className="chat-toggle" onClick={() => setIsOpen(true)}>
          AI Chat
        </button>
      ) : (
        <div className="chat-panel">
          <div className="chat-header">
            <span>AI Chat</span>
            <button className="chat-close" onClick={() => setIsOpen(false)} aria-label="Close chat">×</button>
          </div>

          <div className="chat-body">
            {messages.map((msg) => (
              <div key={msg.id} className={`chat-bubble ${msg.role}`}>
                {msg.text}
              </div>
            ))}
          </div>

          <form className="chat-form" onSubmit={handleSend}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about AQI trends…"
              disabled={loading}
            />
            <button type="submit" disabled={loading || !input.trim()}>
              {loading ? '…' : 'Send'}
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
