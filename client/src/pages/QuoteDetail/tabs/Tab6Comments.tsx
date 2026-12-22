import React, { useState, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Send, Pencil, Trash2, Check, X } from 'lucide-react'
import { api } from '../../../lib/api'
import { useAuth } from '../../../hooks/useAuth'
import { Skeleton } from '../../../components/ui/skeleton'
import { cn } from '../../../lib/utils'

interface Comment {
  id: string
  body: string
  created_at: string
  updated_at: string
  user_id: string
  full_name: string | null
  avatar_url: string | null
  role: string | null
}

const ADMIN_ROLES = ['admin', 'ceo', 'developer', 'owner']

function Avatar({ name, url }: { name: string | null; url: string | null }) {
  if (url) return <img src={url} alt={name ?? ''} className="w-8 h-8 rounded-full object-cover flex-shrink-0" />
  const initials = (name ?? '?').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase()
  return (
    <div className="w-8 h-8 rounded-full bg-[#1e2d4e] flex items-center justify-center flex-shrink-0">
      <span className="text-xs font-semibold text-white">{initials}</span>
    </div>
  )
}

export default function Tab6Comments({ quotationId }: { quotationId: string }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [draft, setDraft]         = useState('')
  const [editId, setEditId]       = useState<string | null>(null)
  const [editBody, setEditBody]   = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const { data: comments = [], isLoading } = useQuery<Comment[]>({
    queryKey: ['quote-comments', quotationId],
    queryFn: () => api.comments.list(quotationId),
  })

  const createMut = useMutation({
    mutationFn: (body: string) => api.comments.create(quotationId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quote-comments', quotationId] })
      setDraft('')
    },
    onError: () => toast.error('Failed to post comment'),
  })

  const updateMut = useMutation({
    mutationFn: ({ cid, body }: { cid: string; body: string }) =>
      api.comments.update(quotationId, cid, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quote-comments', quotationId] })
      setEditId(null)
    },
    onError: () => toast.error('Failed to update comment'),
  })

  const deleteMut = useMutation({
    mutationFn: (cid: string) => api.comments.delete(quotationId, cid),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quote-comments', quotationId] }),
    onError: () => toast.error('Failed to delete comment'),
  })

  function submitDraft(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.trim()) return
    createMut.mutate(draft.trim())
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && draft.trim()) {
      createMut.mutate(draft.trim())
    }
  }

  const isAdmin = ADMIN_ROLES.includes(user?.role ?? '')

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map(i => (
          <div key={i} className="flex gap-3">
            <Skeleton variant="circle" width="32px" height="32px" />
            <div className="flex-1 space-y-1.5">
              <Skeleton variant="line" height="12px" width="120px" />
              <Skeleton variant="line" height="40px" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Comment list */}
      <div className="space-y-4">
        {comments.length === 0 ? (
          <div className="text-center py-12 text-[#9aa3b2]">
            <div className="w-12 h-12 rounded-full bg-[#f4f6fb] flex items-center justify-center mx-auto mb-3">
              <Send className="w-5 h-5 text-[#9aa3b2]" />
            </div>
            <p className="text-sm font-medium text-[#4a5568]">No comments yet</p>
            <p className="text-xs mt-1">Be the first to leave a note on this quote.</p>
          </div>
        ) : (
          comments.map(c => {
            const isOwn   = c.user_id === user?.id
            const canEdit = isOwn
            const canDel  = isOwn || isAdmin
            const editing = editId === c.id

            return (
              <div key={c.id} className="flex gap-3">
                <Avatar name={c.full_name} url={c.avatar_url} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2 mb-1">
                    <span className="text-sm font-semibold text-[#0f1729]">{c.full_name ?? 'Unknown'}</span>
                    {c.role && (
                      <span className="text-[10px] font-medium text-[#9aa3b2] uppercase tracking-wide">{c.role.replace('_', ' ')}</span>
                    )}
                    <span className="text-[11px] text-[#9aa3b2] ml-auto flex-shrink-0">
                      {format(new Date(c.created_at), 'dd MMM yyyy, HH:mm')}
                      {c.updated_at !== c.created_at && <span className="ml-1 italic">(edited)</span>}
                    </span>
                  </div>

                  {editing ? (
                    <div className="space-y-2">
                      <textarea
                        value={editBody}
                        onChange={e => setEditBody(e.target.value)}
                        rows={3}
                        className="w-full text-sm border border-[#c7d2fe] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand/30 resize-none bg-white"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => updateMut.mutate({ cid: c.id, body: editBody.trim() })}
                          disabled={updateMut.isPending || !editBody.trim()}
                          className="flex items-center gap-1 text-xs font-medium text-white bg-[#1e2d4e] px-3 py-1.5 rounded-lg hover:bg-[#162244] disabled:opacity-50 transition-colors"
                        >
                          <Check className="w-3 h-3" /> Save
                        </button>
                        <button
                          onClick={() => setEditId(null)}
                          className="flex items-center gap-1 text-xs font-medium text-[#9aa3b2] hover:text-[#4a5568] px-2 py-1.5 rounded-lg transition-colors"
                        >
                          <X className="w-3 h-3" /> Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="group relative">
                      <p className="text-sm text-[#4a5568] whitespace-pre-wrap leading-relaxed bg-[#f8f9fc] rounded-lg px-3 py-2.5 border border-[#f0f2f7]">
                        {c.body}
                      </p>
                      {(canEdit || canDel) && (
                        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
                          {canEdit && (
                            <button
                              onClick={() => { setEditId(c.id); setEditBody(c.body) }}
                              className="p-1 rounded bg-white shadow-sm border border-[#e5e8ef] text-[#9aa3b2] hover:text-[#4a5568]"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                          {canDel && (
                            <button
                              onClick={() => deleteMut.mutate(c.id)}
                              className="p-1 rounded bg-white shadow-sm border border-[#e5e8ef] text-[#9aa3b2] hover:text-red-500"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* New comment form */}
      <form onSubmit={submitDraft} className="flex gap-3 pt-2 border-t border-[#f0f2f7]">
        <Avatar name={user?.full_name ?? null} url={null} />
        <div className="flex-1 space-y-2">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Leave a comment… (Ctrl+Enter to submit)"
            rows={3}
            className="w-full text-sm border border-[#e5e8ef] rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand/30 resize-none bg-white placeholder:text-[#c2c8d6]"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!draft.trim() || createMut.isPending}
              className={cn(
                'flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg transition-colors',
                draft.trim()
                  ? 'bg-[#1e2d4e] text-white hover:bg-[#162244]'
                  : 'bg-[#f4f6fb] text-[#9aa3b2] cursor-not-allowed',
              )}
            >
              <Send className="w-3.5 h-3.5" />
              {createMut.isPending ? 'Posting…' : 'Post comment'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
