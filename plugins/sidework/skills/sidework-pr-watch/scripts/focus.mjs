// Pick a place to start reading. Only GitHub state and authorship determine
// the signal. The agent still needs to read the discussion for intent.
export function reviewFocus(snapshot, prUrl, author) {
  const { status, reviewDecision, reviews, threads, requestedReviewers, omittedReviewRequests } = snapshot;
  const signal = (kind, url = prUrl) => ({ kind, url });
  if (status === 'merged' || status === 'closed') return signal(status);

  const request = reviews
    .filter(review => review.isCurrentOpinion && review.state === 'CHANGES_REQUESTED')
    .sort(newestFirst)[0];
  if (reviewDecision === 'CHANGES_REQUESTED' || (!reviewDecision && request)) {
    return signal('changes-requested', request?.url);
  }

  const byAuthor = comment => author && comment.author?.toLowerCase() === author.toLowerCase();
  const open = threads.filter(thread => !thread.isResolved && thread.comments.some(comment => !byAuthor(comment)));
  const latest = open.filter(thread => !thread.isOutdated)
    .map(thread => thread.comments.at(-1)).sort(newestFirst);
  const unanswered = latest.find(comment => !byAuthor(comment));
  if (unanswered) return signal('unresolved-thread', unanswered.url);
  const outdated = open.filter(thread => thread.isOutdated)
    .map(thread => thread.comments.at(-1)).sort(newestFirst)[0];
  if (outdated) return signal('outdated-thread', outdated.url);
  if (latest.length) return signal('author-replied', latest[0].url);

  if (requestedReviewers.length || omittedReviewRequests) return signal('review-requested');
  if (reviewDecision === 'REVIEW_REQUIRED') return signal('review-required');
  if (reviewDecision === 'APPROVED') return signal('approved');
  return signal('no-signal');
}

function newestFirst(a, b) {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt);
}
