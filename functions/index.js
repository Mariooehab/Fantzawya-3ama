const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
initializeApp();
const adminDb = getFirestore();

exports.recordCompletedStudyRoom = onDocumentUpdated({
  document: 'studyRooms/{roomId}',
  region: 'us-central1',
  retry: true
}, async (event) => {
  const previousRoom = event.data?.before.data();
  const room = event.data?.after.data();
  if (!previousRoom || !room || previousRoom.status === 'completed' || room.status !== 'completed') return;

  if (!Number.isSafeInteger(room.finalSeconds) || room.finalSeconds < 0) {
    throw new Error(`Completed study room ${event.params.roomId} has invalid finalSeconds.`);
  }
  if (!Array.isArray(room.memberUids) || room.memberUids.some(uid => typeof uid !== 'string')) {
    throw new Error(`Completed study room ${event.params.roomId} has invalid memberUids.`);
  }
  if (!['stopwatch', 'countdown', 'until'].includes(room.mode)) {
    throw new Error(`Completed study room ${event.params.roomId} has invalid mode.`);
  }

  const memberUids = [...new Set(room.memberUids)];
  if (memberUids.length === 0) return;
  if (!memberUids.includes(room.ownerUid)) {
    throw new Error(`Completed study room ${event.params.roomId} is missing its owner from memberUids.`);
  }

  const roomId = event.params.roomId;
  const completedAt = room.endedAt || event.data.after.updateTime;
  const completedAtMillis = timestampMillis(completedAt);
  if (!completedAtMillis) {
    throw new Error(`Completed study room ${roomId} has an invalid endedAt timestamp.`);
  }

  // Store a separate duration for every participant. Late joiners start at
  // their accepted invite's respondedAt, not at the room's original start.
  await Promise.all(memberUids.map(async (uid) => {
    const completionRef = adminDb.collection('studyRoomCompletions').doc(`${roomId}_${uid}`);
    const inviteRef = adminDb.collection('studyRoomInvites').doc(`${roomId}_${uid}`);
    await adminDb.runTransaction(async (transaction) => {
      const isCreator = uid === (room.createdByUid || room.ownerUid);
      const [completionSnapshot, inviteSnapshot] = await Promise.all([
        transaction.get(completionRef),
        isCreator ? Promise.resolve(null) : transaction.get(inviteRef)
      ]);
      // A participant who already left/kicked has a finalized completion.
      // Never overwrite it when the room-level completion trigger runs.
      if (completionSnapshot.exists) return;

      const inviteData = inviteSnapshot?.exists ? inviteSnapshot.data() : null;
      const participantStartedAtMillis = getParticipantStartMillis(room, uid, inviteData);
      const durationSeconds = getParticipantElapsedSeconds(
        room, participantStartedAtMillis, completedAtMillis
      );
      if (!participantStartedAtMillis || durationSeconds <= 0) return;

      transaction.set(completionRef, {
        roomId,
        uid,
        durationSeconds,
        mode: room.mode,
        startedAt: Timestamp.fromMillis(participantStartedAtMillis),
        endedAt: completedAt,
        completedAt
      });
    });
  }));
});

function timestampMillis(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function getParticipantStartMillis(room, uid, inviteData = null) {
  const roomStartedAt = timestampMillis(room?.startedAt);
  if (!roomStartedAt) return 0;

  const originalCreatorUid = room?.createdByUid || room?.ownerUid;
  if (uid === originalCreatorUid) return roomStartedAt;

  const acceptedAt = timestampMillis(inviteData?.respondedAt);
  return acceptedAt > roomStartedAt ? acceptedAt : roomStartedAt;
}

function getParticipantElapsedSeconds(room, participantStartedAtMillis, endMillis) {
  if (!['stopwatch', 'countdown', 'until'].includes(room.mode)) {
    throw new HttpsError('failed-precondition', 'The session timer mode is invalid.');
  }
  if (!participantStartedAtMillis || !Number.isFinite(endMillis)) return 0;

  const roomStartedAt = timestampMillis(room.startedAt);
  if (!roomStartedAt) throw new HttpsError('failed-precondition', 'The session start time is not available yet.');

  let effectiveEndMillis = endMillis;
  if (room.mode === 'countdown') {
    effectiveEndMillis = Math.min(
      effectiveEndMillis,
      roomStartedAt + Math.max(0, Number(room.durationSeconds) || 0) * 1000
    );
  } else if (room.mode === 'until') {
    const targetEndAt = timestampMillis(room.targetEndAt);
    if (!targetEndAt) throw new HttpsError('failed-precondition', 'The session end time is invalid.');
    effectiveEndMillis = Math.min(effectiveEndMillis, targetEndAt);
  }

  return Math.max(0, Math.floor((effectiveEndMillis - participantStartedAtMillis) / 1000));
}

function getRoomElapsedSeconds(room, nowMillis) {
  const roomStartedAt = timestampMillis(room?.startedAt);
  if (!roomStartedAt) throw new HttpsError('failed-precondition', 'The session start time is not available yet.');
  return getParticipantElapsedSeconds(room, roomStartedAt, nowMillis);
}

exports.manageStudyRoom = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to manage this Study Session.');

  const { action, roomId, targetUid, inviteId } = request.data || {};
  if (!['start', 'end', 'join', 'leave', 'kick'].includes(action) ||
      typeof roomId !== 'string' || !roomId || roomId.length > 150 || roomId.includes('/')) {
    throw new HttpsError('invalid-argument', 'The Study Session action is invalid.');
  }

  const uid = request.auth.uid;
  const roomRef = adminDb.collection('studyRooms').doc(roomId);
  const now = Timestamp.now();
  const nowMillis = now.toMillis();

  return adminDb.runTransaction(async (transaction) => {
    const roomSnapshot = await transaction.get(roomRef);
    if (!roomSnapshot.exists) throw new HttpsError('not-found', 'This Study Session no longer exists.');
    const room = roomSnapshot.data();
    const members = Array.isArray(room.memberUids) ? room.memberUids : [];
    const kickedUids = Array.isArray(room.kickedUids) ? room.kickedUids : [];

    if (action === 'join') {
      if (typeof inviteId !== 'string' || !inviteId || inviteId.length > 200 || inviteId.includes('/')) {
        throw new HttpsError('invalid-argument', 'The invitation is invalid.');
      }
      const inviteRef = adminDb.collection('studyRoomInvites').doc(inviteId);
      const inviteSnapshot = await transaction.get(inviteRef);
      if (!inviteSnapshot.exists) {
        throw new HttpsError('permission-denied', 'This invitation is no longer available.');
      }
      const invite = inviteSnapshot.data();
      if (inviteId !== `${roomId}_${uid}` || invite.roomId !== roomId ||
          invite.recipientUid !== uid || invite.senderUid !== room.ownerUid || invite.status !== 'pending') {
        throw new HttpsError('permission-denied', 'This invitation is no longer available.');
      }
      if (room.status !== 'waiting' && room.status !== 'active') {
        throw new HttpsError('failed-precondition', 'This Study Session is no longer accepting participants.');
      }
      if (kickedUids.includes(uid)) {
        throw new HttpsError('permission-denied', 'The host removed you from this session.');
      }
      if (members.includes(uid)) throw new HttpsError('already-exists', 'You are already in this session.');
      if (!members.length || !members.includes(room.ownerUid) ||
          members.some(memberUid => typeof memberUid !== 'string') || members.length >= 100) {
        throw new HttpsError('failed-precondition', 'This Study Session cannot accept more participants.');
      }

      const readyUids = Array.isArray(room.readyUids)
        ? room.readyUids.filter(memberUid => members.includes(memberUid) && memberUid !== uid)
        : [];
      transaction.update(roomRef, { memberUids: [...members, uid], readyUids });
      transaction.update(inviteRef, { status: 'accepted', respondedAt: now });
      return { status: room.status };
    }

    if (action === 'start') {
      if (room.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the host can start this session.');
      if (room.status !== 'waiting' || !members.includes(uid)) {
        throw new HttpsError('failed-precondition', 'This session is not waiting for a start.');
      }
      let targetEndAt = '';
      if (room.mode === 'countdown') {
        const durationSeconds = Number(room.durationSeconds);
        if (!Number.isInteger(durationSeconds) || durationSeconds < 60 || durationSeconds > 86400) {
          throw new HttpsError('failed-precondition', 'The countdown duration is invalid.');
        }
        targetEndAt = new Date(nowMillis + durationSeconds * 1000).toISOString();
      } else if (room.mode === 'until') {
        const endMillis = timestampMillis(room.targetEndAt);
        if (!endMillis || endMillis <= nowMillis) {
          throw new HttpsError('failed-precondition', 'The selected end time has already passed.');
        }
      } else if (room.mode !== 'stopwatch') {
        throw new HttpsError('failed-precondition', 'The session timer mode is invalid.');
      }
      transaction.update(roomRef, { status: 'active', startedAt: now, targetEndAt });
      return { status: 'active' };
    }

    if (action === 'end') {
      if (room.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the host can end this session.');
      if (room.status !== 'active') throw new HttpsError('failed-precondition', 'This session has already ended.');
      const finalSeconds = getRoomElapsedSeconds(room, nowMillis);
      transaction.update(roomRef, { status: 'completed', endedAt: now, finalSeconds, autoEnded: request.data.autoEnded === true });
      return { status: 'completed', finalSeconds };
    }

    if (action === 'leave') {
      if (!members.includes(uid)) throw new HttpsError('failed-precondition', 'You are not a participant in this session.');
      if (room.status === 'active' && !timestampMillis(room.startedAt)) {
        throw new HttpsError('failed-precondition', 'The session start time is not available yet.');
      }
      const remainingMembers = members.filter(memberUid => memberUid !== uid);
      const isHost = room.ownerUid === uid;
      const nextHostUid = isHost ? remainingMembers[0] : null;
      const profileRef = nextHostUid
        ? adminDb.collection('publicProfiles').doc(nextHostUid)
        : null;
      const completionRef = room.status === 'active'
        ? adminDb.collection('studyRoomCompletions').doc(`${roomId}_${uid}`)
        : null;
      const inviteRef = uid === (room.createdByUid || room.ownerUid)
        ? null
        : adminDb.collection('studyRoomInvites').doc(`${roomId}_${uid}`);
      const [profileSnapshot, completionSnapshot, inviteSnapshot] = await Promise.all([
        profileRef ? transaction.get(profileRef) : Promise.resolve(null),
        completionRef ? transaction.get(completionRef) : Promise.resolve(null),
        inviteRef ? transaction.get(inviteRef) : Promise.resolve(null)
      ]);

      const revision = (Number(room.participantEventRevision) || 0) + 1;
      const updates = {
        memberUids: remainingMembers,
        participantEventRevision: revision,
        lastParticipantEvent: { uid, actorUid: uid, action: 'left', revision, createdAt: now }
      };
      if (isHost && nextHostUid) {
        updates.ownerUid = nextHostUid;
        updates.ownerUsername = profileSnapshot?.exists ? profileSnapshot.data().username || 'Member' : 'Member';
      } else if (isHost && !remainingMembers.length && room.status === 'active') {
        updates.status = 'completed';
        updates.endedAt = now;
        updates.finalSeconds = getRoomElapsedSeconds(room, nowMillis);
        updates.autoEnded = false;
      } else if (isHost && !remainingMembers.length && room.status === 'waiting') {
        updates.status = 'cancelled';
        updates.endedAt = now;
      }

      if (completionRef && !completionSnapshot.exists) {
        const inviteData = inviteSnapshot?.exists ? inviteSnapshot.data() : null;
        const participantStartedAtMillis = getParticipantStartMillis(room, uid, inviteData);
        const durationSeconds = getParticipantElapsedSeconds(
          room, participantStartedAtMillis, nowMillis
        );
        if (durationSeconds > 0) {
          transaction.set(completionRef, {
            roomId,
            uid,
            durationSeconds,
            mode: room.mode,
            startedAt: Timestamp.fromMillis(participantStartedAtMillis),
            endedAt: now,
            completedAt: now
          });
        }
      }
      transaction.update(roomRef, updates);
      return {
        status: updates.status || room.status,
        ownerUid: updates.ownerUid || room.ownerUid,
        hostTransferred: Boolean(isHost && nextHostUid)
      };
    }

    if (action === 'kick') {
      if (room.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the host can remove participants.');
      if (room.status !== 'waiting' && room.status !== 'active') {
        throw new HttpsError('failed-precondition', 'Participants can only be removed from a live or waiting session.');
      }
      if (typeof targetUid !== 'string' || !targetUid || targetUid.length > 128 || targetUid.includes('/') ||
          targetUid === uid || !members.includes(targetUid)) {
        throw new HttpsError('invalid-argument', 'Choose another current participant to remove.');
      }
      if (room.status === 'active' && !timestampMillis(room.startedAt)) {
        throw new HttpsError('failed-precondition', 'The session start time is not available yet.');
      }
      const remainingMembers = members.filter(memberUid => memberUid !== targetUid);
      const completionRef = room.status === 'active'
        ? adminDb.collection('studyRoomCompletions').doc(`${roomId}_${targetUid}`)
        : null;
      const inviteRef = targetUid === (room.createdByUid || room.ownerUid)
        ? null
        : adminDb.collection('studyRoomInvites').doc(`${roomId}_${targetUid}`);
      const [completionSnapshot, inviteSnapshot] = await Promise.all([
        completionRef ? transaction.get(completionRef) : Promise.resolve(null),
        inviteRef ? transaction.get(inviteRef) : Promise.resolve(null)
      ]);
      const revision = (Number(room.participantEventRevision) || 0) + 1;
      transaction.update(roomRef, {
        memberUids: remainingMembers,
        kickedUids: [...new Set([...kickedUids, targetUid])],
        participantEventRevision: revision,
        lastParticipantEvent: { uid: targetUid, actorUid: uid, action: 'kicked', revision, createdAt: now }
      });
      transaction.set(adminDb.collection('studyRoomRemovals').doc(`${roomId}_${targetUid}`), {
        roomId,
        uid: targetUid,
        roomName: room.name || 'Study Session',
        type: 'kicked',
        createdAt: now
      });
      if (completionRef && !completionSnapshot.exists) {
        const inviteData = inviteSnapshot?.exists ? inviteSnapshot.data() : null;
        const participantStartedAtMillis = getParticipantStartMillis(room, targetUid, inviteData);
        const durationSeconds = getParticipantElapsedSeconds(
          room, participantStartedAtMillis, nowMillis
        );
        if (durationSeconds > 0) {
          transaction.set(completionRef, {
            roomId,
            uid: targetUid,
            durationSeconds,
            mode: room.mode,
            startedAt: Timestamp.fromMillis(participantStartedAtMillis),
            endedAt: now,
            completedAt: now
          });
        }
      }
      return { status: room.status };
    }

    throw new HttpsError('invalid-argument', 'The Study Session action is not supported.');
  }).catch((error) => {
    if (action !== 'join' || error instanceof HttpsError) throw error;
    logger.error('Study Session join transaction failed', {
      roomId,
      inviteId,
      code: error.code || 'unknown',
      message: error.message,
      stack: error.stack
    });
    throw new HttpsError('internal', 'Could not join this Study Session. Please try again.');
  });
});

// Secure League joining: invite codes are checked only by trusted server code.
// The client never reads inviteCode to discover a league and cannot edit memberUids.
exports.joinLeague = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in to join a Study League.');
  }

  const code = String(request.data?.inviteCode || '').trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
    throw new HttpsError('invalid-argument', 'The invite code is invalid.');
  }

  const matches = await adminDb.collection('leagues')
    .where('inviteCode', '==', code)
    .limit(2)
    .get();

  if (matches.empty) {
    throw new HttpsError('not-found', 'Invite code not found. Check the code and try again.');
  }
  if (matches.size !== 1) {
    logger.error('Duplicate Study League invite code detected.');
    throw new HttpsError('failed-precondition', 'This invite code is ambiguous. Contact the league owner.');
  }

  const leagueRef = matches.docs[0].ref;
  const uid = request.auth.uid;

  return adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(leagueRef);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'This Study League no longer exists.');
    }

    const league = snapshot.data();
    if (league.inviteCode !== code || league.deletionPending === true) {
      throw new HttpsError('not-found', 'Invite code not found. Check the code and try again.');
    }
    if (!Array.isArray(league.memberUids) || typeof league.name !== 'string') {
      throw new HttpsError('failed-precondition', 'This Study League has invalid membership data.');
    }
    if (league.memberUids.includes(uid)) {
      return {
        leagueId: leagueRef.id,
        name: league.name,
        ownerUid: league.ownerUid,
        inviteCode: league.inviteCode,
        memberUids: league.memberUids
      };
    }
    if (league.memberUids.length >= 100) {
      throw new HttpsError('resource-exhausted', 'This Study League has reached its member limit.');
    }

    const memberUids = [...league.memberUids, uid];
    transaction.update(leagueRef, { memberUids });

    return {
      leagueId: leagueRef.id,
      name: league.name,
      ownerUid: league.ownerUid,
      inviteCode: league.inviteCode,
      memberUids
    };
  });
});



// ------------------------------------------------------------
