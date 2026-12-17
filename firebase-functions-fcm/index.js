const { onValueCreated } = require('firebase-functions/v2/database');
const { onRequest } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getMessaging } = require('firebase-admin/messaging');

initializeApp();

exports.onIncomingCallSignal = onValueCreated(
  {
    ref: '/facetoface_shared_v1/call_signals/{signalId}',
    region: 'asia-southeast1'
  },
  async (event) => {
    const sig = event.data.val();
    if (!sig || sig.status !== 'ringing' || !sig.toRoom) return null;

    const db = getDatabase();
    const tokensSnap = await db.ref(`/facetoface_shared_v1/fcm_tokens/${sig.toRoom}`).get();
    if (!tokensSnap.exists()) return null;

    const rawTokens = tokensSnap.val();
    const tokens = Array.isArray(rawTokens)
      ? rawTokens.filter(Boolean)
      : (typeof rawTokens === 'object' && rawTokens ? Object.values(rawTokens).filter(Boolean) : []);

    if (!tokens.length) return null;

    const callerName = String(sig.callerName || sig.fromRoom || 'TelePhone');
    const callType = sig.callType === 'audio' ? 'Audio' : 'Video';

    const message = {
      tokens,
      notification: {
        title: `${callerName} · Incoming ${callType} Call`,
        body: 'Tap to open TelePhone and answer'
      },
      data: {
        callerName,
        callType: sig.callType || 'video',
        fromRoom: String(sig.fromRoom || ''),
        toRoom: String(sig.toRoom || ''),
        signalKey: String(event.params.signalId || '')
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'telephone_calls',
          sound: 'default',
          priority: 'max'
        }
      },
      apns: {
        headers: { 'apns-priority': '10' },
        payload: {
          aps: {
            sound: 'default',
            contentAvailable: true
          }
        }
      }
    };

    const response = await getMessaging().sendEachForMulticast(message);
    return { successCount: response.successCount, failureCount: response.failureCount };
  }
);

exports.sendCallPushWebhook = onRequest({ region: 'asia-southeast1', cors: true }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const { token, tokens, callerName = 'TelePhone', callType = 'video', fromRoom = '', toRoom = '' } = req.body || {};
  const targetTokens = Array.isArray(tokens) ? tokens.filter(Boolean) : (token ? [token] : []);
  if (!targetTokens.length) {
    res.status(400).json({ error: 'Missing FCM device token(s)' });
    return;
  }
  const labelType = callType === 'audio' ? 'Audio' : 'Video';
  const result = await getMessaging().sendEachForMulticast({
    tokens: targetTokens,
    notification: {
      title: `${callerName} · Incoming ${labelType} Call`,
      body: 'Tap to answer incoming call'
    },
    data: {
      callerName: String(callerName),
      callType: String(callType),
      fromRoom: String(fromRoom),
      toRoom: String(toRoom)
    }
  });
  res.json({ successCount: result.successCount, failureCount: result.failureCount });
});
