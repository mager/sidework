export const PREVIEW_LIMIT = 100;
const preview = database => database.collection('sidework_admission').doc('preview');

// This read only informs the signup copy. OAuth completion decides access.
export async function previewClosed(database) {
  const snapshot = await preview(database).get();
  return snapshot.exists ? snapshot.data().closed : undefined;
}

// Serialize signup and owner decisions on one document. Call after all other
// reads, inside the transaction that writes the account and any admin audit.
export async function changeAdmission(transaction, database, ownerId, action) {
  if (!/^[1-9]\d*$/.test(ownerId)) {
    if (action === 'signup') return false;
    throw new Error('Missing preview owner');
  }
  const ref = preview(database);
  const snapshot = await transaction.get(ref);
  let used, closed;
  if (snapshot.exists) {
    const state = snapshot.data();
    ({ used, closed } = state);
    if (state.ownerId !== ownerId || !Number.isSafeInteger(used) || used < 1 || typeof closed !== 'boolean') {
      throw new Error('Invalid preview capacity');
    }
  } else {
    // Bootstrap once from existing approvals. Reserve one place for the
    // configured owner even if their first sign-in comes after the launch.
    const accounts = database.collection('sidework_accounts');
    const approved = await transaction.get(accounts.where('status', '==', 'approved').select());
    used = 1 + approved.docs.filter(doc => doc.id !== ownerId).length;
    closed = used >= PREVIEW_LIMIT;
  }

  if (action === 'owner') {
    // The reservation is already counted. Never create an extra place.
    if (used > PREVIEW_LIMIT) throw new Error('No owner reservation');
  } else if (action === 'return') {
    if (used <= 1) throw new Error('Invalid preview capacity');
    used--;
  } else if (action === 'grant' || action === 'signup') {
    if (used >= PREVIEW_LIMIT || (action === 'signup' && closed)) {
      if (!snapshot.exists) transaction.set(ref, { ownerId, used, closed: true });
      return false;
    }
    used++;
  } else {
    throw new Error('Unknown admission action');
  }
  // Once the preview fills, only the owner may refill a vacated spot.
  transaction.set(ref, { ownerId, used, closed: closed || used >= PREVIEW_LIMIT });
  return true;
}
