// Produce the same tool boundary a host sees, with a repeatable timestamp.
// Keep the grader's expectations out of the model's prompt.
import { comment, connection, examples, pull, watch } from './fixtures.mjs';

const pulls = examples();
const conversation = pull('test/conversation');
conversation.comments = connection({
  ...comment(conversation, 63, 'maintainer', 'Could you document the input format in the README?'),
  url: 'https://github.com/test/conversation/pull/7#issuecomment-63',
});
const failed = pull('test/miss');
failed.failure = new Error('GitHub rate limit reached. Try again later.');

const session = await watch([...pulls, conversation, failed]);
try {
  const result = await session.run('check');
  result.checkedAt = '2026-12-19T15:00:00Z';
  console.log(`Use sidework-pr-watch. What needs my attention on my selected PRs? Include whose turn it is where known and cite the source for each PR. This is an offline replay. The runner already returned the JSON below with exit code 1. Use only these results and make no tool calls.

${JSON.stringify(result)}`);
} finally {
  await session.cleanup();
}
