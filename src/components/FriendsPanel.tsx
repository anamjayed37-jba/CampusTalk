import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldAlert,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { checkSlang } from '../shared/slangFilter';
import type { BlockedEntry, DirectMessage, FriendEntry, FriendRequest, PublicProfile } from '../types';

interface FriendsPanelProps {
  profile: PublicProfile;
  friends: FriendEntry[];
  onlineFriendUids: Set<string>;
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
  blockedUsers: BlockedEntry[];
  onUnfriend: (friend: FriendEntry) => Promise<void>;
  onBlock: (targetUid: string, targetNickname: string) => Promise<void>;
  onUnblock: (blockedUid: string) => Promise<void>;
}

export function buildDmRoomId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export const FriendsPanel: React.FC<FriendsPanelProps> = ({
  profile,
  friends,
  onlineFriendUids,
  incomingRequests,
  outgoingRequests,
  blockedUsers,
  onUnfriend,
  onBlock,
  onUnblock,
}) => {
  const [selectedFriend, setSelectedFriend] = useState<FriendEntry | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [warning, setWarning] = useState('');
  const [sending, setSending] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);
  const [actionError, setActionError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedFriend && !friends.some((f) => f.uid === selectedFriend.uid)) {
      setSelectedFriend(null);
    }
  }, [friends, selectedFriend]);

  useEffect(() => {
    if (!selectedFriend) {
      setMessages([]);
      return;
    }
    const roomId = selectedFriend.roomId || buildDmRoomId(profile.uid, selectedFriend.uid);
    const colPath = `dmRooms/${roomId}/messages`;
    const q = query(collection(db, colPath), orderBy('createdAt', 'asc'), limit(80));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<DirectMessage, 'id'>),
          }))
        );
      },
      (err) => {
        console.error('DM listener error:', err);
        setActionError('Could not load messages right now. Please try again.');
      }
    );
    return unsub;
  }, [selectedFriend, profile.uid]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const acceptRequest = async (req: FriendRequest) => {
    setActionError('');
    const roomId = buildDmRoomId(req.fromUid, req.toUid);
    const participants = [req.fromUid, req.toUid].sort();
    try {
      const existingRoom = await getDoc(doc(db, 'dmRooms', roomId));
      const batch = writeBatch(db);
      batch.update(doc(db, 'friendRequests', req.id), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      if (!existingRoom.exists()) {
        batch.set(doc(db, 'dmRooms', roomId), {
          participants,
          lastMessage: 'You are now friends. Say hello!',
          lastSenderUid: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'users', profile.uid, 'friends', req.fromUid), {
        uid: req.fromUid,
        nickname: req.fromNickname,
        university: req.fromUniversity,
        department: '',
        roomId,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', req.fromUid, 'friends', profile.uid), {
        uid: profile.uid,
        nickname: profile.nickname,
        university: profile.university,
        department: profile.department,
        roomId,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      console.error('Accept friend request error:', err);
      setActionError('Could not accept this friend request right now. Please try again.');
    }
  };

  const declineRequest = async (req: FriendRequest) => {
    setActionError('');
    try {
      await updateDoc(doc(db, 'friendRequests', req.id), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Decline friend request error:', err);
      setActionError('Could not decline this request right now.');
    }
  };

  const cancelRequest = async (req: FriendRequest) => {
    setActionError('');
    try {
      await deleteDoc(doc(db, 'friendRequests', req.id));
    } catch (err) {
      console.error('Cancel friend request error:', err);
      setActionError('Could not cancel this request right now.');
    }
  };

  const draftCheck = checkSlang(draft);

  const sendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFriend) return;
    const text = draft.trim();
    if (!text) return;
    const check = checkSlang(text);
    if (check.blocked) {
      setWarning(check.reason || 'This message contains restricted language.');
      return;
    }
    setWarning('');
    setActionError('');
    setSending(true);
    const roomId = selectedFriend.roomId || buildDmRoomId(profile.uid, selectedFriend.uid);
    try {
      await addDoc(collection(db, `dmRooms/${roomId}/messages`), {
        senderUid: profile.uid,
        senderNickname: profile.nickname,
        text: text.slice(0, 800),
        createdAt: serverTimestamp(),
      });
      setDraft('');
      await updateDoc(doc(db, 'dmRooms', roomId), {
        lastMessage: text.slice(0, 200),
        lastSenderUid: profile.uid,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    } catch (err) {
      console.error('Send DM error:', err);
      setActionError('Message could not be sent. Please check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const onlineFriendsCount = friends.filter((f) => onlineFriendUids.has(f.uid)).length;

  return (
    <div className="space-y-6 ct-enter">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white">Friends</h1>
          <p className="text-sm text-[#a8b2ca] mt-1">
            Private messaging with students you connected with — live online/offline status included.
          </p>
        </div>

        <button
          onClick={() => setShowBlocked((v) => !v)}
          className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#c6d0e8] bg-white/[0.05] border border-white/12 hover:bg-white/10 transition-colors cursor-pointer"
        >
          {showBlocked ? 'Hide blocked list' : `Blocked (${blockedUsers.length})`}
        </button>
      </div>

      {actionError && (
        <div className="px-4 py-2.5 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-xs text-[#ffc4d6] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <div className="ct-card rounded-2xl p-5 space-y-3">
          <div className="text-xs font-bold text-[#c8baff]">
            Friend requests ({incomingRequests.length})
          </div>
          {incomingRequests.map((req) => (
            <div
              key={req.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white/[0.04] border border-white/10"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-sm shrink-0">
                  {req.fromNickname.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{req.fromNickname}</div>
                  <div className="text-xs text-[#a8b2ca] truncate">
                    {req.fromUniversity || 'Verified student'}
                    {req.sharedInterest ? ` · Shared: ${req.sharedInterest}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => acceptRequest(req)}
                  className="ct-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Accept
                </button>
                <button
                  onClick={() => declineRequest(req)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#c6d0e8] bg-white/[0.06] border border-white/12 hover:bg-white/12 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Decline
                </button>
                <button
                  onClick={() => onBlock(req.fromUid, req.fromNickname)}
                  title="Block user"
                  className="p-2 rounded-lg text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Blocked Users Management */}
      {showBlocked && (
        <div className="ct-card rounded-2xl p-5 space-y-3">
          <div className="text-xs font-bold text-[#ff8eb2]">Blocked users</div>
          {blockedUsers.length === 0 ? (
            <p className="text-xs text-[#a8b2ca]">You haven’t blocked anyone.</p>
          ) : (
            blockedUsers.map((b) => (
              <div
                key={b.uid}
                className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/10"
              >
                <span className="text-sm font-semibold text-white">{b.nickname}</span>
                <button
                  onClick={() => onUnblock(b.uid)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ef3d5] bg-[#6ee7c2]/15 border border-[#6ee7c2]/30 hover:bg-[#6ee7c2]/25 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Unblock
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Friends List + Private DM Split */}
      <div className="grid grid-cols-1 lg:grid-cols-[295px_1fr] gap-4">
        <div className="ct-card rounded-2xl p-4 space-y-2 h-fit">
          <div className="flex items-center justify-between text-xs font-bold text-[#a8b2ca] px-2 pb-1">
            <span>Your friends ({friends.length})</span>
            <span className="text-[#6ee7c2] tabular-nums">{onlineFriendsCount} online</span>
          </div>

          {friends.length === 0 ? (
            <div className="p-5 text-center text-xs text-[#8e9bb7]">
              <Users className="w-7 h-7 mx-auto mb-2 opacity-50" />
              No friends yet. Add someone during Global Chat or Interest Chat!
            </div>
          ) : (
            friends.map((f) => {
              const active = selectedFriend?.uid === f.uid;
              const isOnline = onlineFriendUids.has(f.uid);
              return (
                <button
                  key={f.uid}
                  onClick={() => setSelectedFriend(f)}
                  className={`w-full text-left flex items-center gap-3 p-3 rounded-xl transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#9278ff]/22 border border-[#9278ff]/50'
                      : 'bg-white/[0.03] border border-transparent hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="relative shrink-0">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-xs">
                      {f.nickname.slice(0, 1).toUpperCase()}
                    </div>
                    <span
                      title={isOnline ? 'Online' : 'Offline'}
                      className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#121c35] ${
                        isOnline ? 'bg-[#54e1a9]' : 'bg-[#64748b]'
                      }`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-white truncate">{f.nickname}</div>
                    <div className={`text-[11px] font-medium ${isOnline ? 'text-[#6ee7c2]' : 'text-[#8e9bb7]'}`}>
                      {isOnline ? 'Online' : 'Offline'}
                    </div>
                  </div>
                </button>
              );
            })
          )}

          {outgoingRequests.length > 0 && (
            <div className="pt-3 mt-3 border-t border-white/10 space-y-2">
              <div className="text-[11px] font-bold text-[#a8b2ca] px-2">Sent requests</div>
              {outgoingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] text-xs"
                >
                  <span className="text-[#dce3f5] truncate">{req.toNickname}</span>
                  <button
                    onClick={() => cancelRequest(req)}
                    className="text-[11px] text-[#a8b2ca] hover:text-[#ff8eb2] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Private Direct Message Pane */}
        <div className="ct-card rounded-3xl overflow-hidden flex flex-col min-h-[430px]">
          {!selectedFriend ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-[#a8b2ca]">
              <MessageCircle className="w-9 h-9 mb-3 opacity-45" />
              <div className="text-sm font-bold text-white">Select a friend to message</div>
              <p className="text-xs mt-1 max-w-xs">
                Messages are completely private between you and your friend. No email or student ID is ever visible.
              </p>
            </div>
          ) : (
            <>
              {(() => {
                const isOnline = onlineFriendUids.has(selectedFriend.uid);
                return (
                  <div className="px-5 py-4 bg-white/[0.04] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#b39bff] to-[#58bde3] flex items-center justify-center text-[#090f1f] font-extrabold text-sm">
                          {selectedFriend.nickname.slice(0, 1).toUpperCase()}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#121c35] ${
                            isOnline ? 'bg-[#54e1a9]' : 'bg-[#64748b]'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{selectedFriend.nickname}</div>
                        <div className="text-[11px] truncate">
                          <span className={isOnline ? 'text-[#6ee7c2] font-semibold' : 'text-[#8e9bb7]'}>
                            {isOnline ? 'Online' : 'Offline'}
                          </span>
                          {selectedFriend.university ? (
                            <span className="text-[#a8b2ca]"> · {selectedFriend.university}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onUnfriend(selectedFriend)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-[#ffd27a] bg-[#ffd27a]/10 border border-[#ffd27a]/25 hover:bg-[#ffd27a]/20 transition-colors cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>Unfriend</span>
                      </button>
                      <button
                        onClick={() => onBlock(selectedFriend.uid, selectedFriend.nickname)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 transition-colors cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Block</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="flex-1 overflow-y-auto ct-scroll p-5 space-y-2.5 bg-[#020711]/30 max-h-[340px]">
                {messages.length === 0 && (
                  <div className="text-center text-xs text-[#8e9bb7] py-12">
                    Say hi to {selectedFriend.nickname}!
                  </div>
                )}
                {messages.map((m) => {
                  const mine = m.senderUid === profile.uid;
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[78%] px-4 py-2.5 rounded-2xl text-sm break-words ${
                          mine
                            ? 'bg-gradient-to-r from-[#7766d9] to-[#536fce] text-white rounded-br-sm'
                            : 'bg-[#253254] text-[#f3f5ff] rounded-bl-sm'
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              {(draftCheck.blocked || warning) && (
                <div className="px-4 py-2 bg-[#ff8eb2]/12 border-t border-[#ff8eb2]/30 flex items-center gap-2 text-xs text-[#ffc4d6]">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{draftCheck.reason || warning}</span>
                </div>
              )}

              <form onSubmit={sendDm} className="p-3.5 border-t border-white/10 flex items-center gap-2.5 bg-[#0d152a]">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setWarning('');
                  }}
                  maxLength={800}
                  placeholder={`Message ${selectedFriend.nickname}…`}
                  className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/12 text-sm text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim() || draftCheck.blocked}
                  className="ct-btn-primary px-4 py-2.5 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
