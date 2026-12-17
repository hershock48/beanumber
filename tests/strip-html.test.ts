import assert from 'node:assert/strict';
import { stripHtml } from '../src/lib/strip-html';

// The line people saw under the subject of the 2026-12-17 reminder.
assert.equal(
  stripHtml('<a href="x">Go to Abigail&rsquo;s page</a><p>We don&rsquo;t have it</p>'),
  'Go to Abigail’s page We don’t have it'
);
assert.equal(stripHtml('Merry Christmas,<br>Kevin'), 'Merry Christmas, Kevin');
assert.equal(stripHtml('a&nbsp;&middot;&nbsp;b &#39;c&#39; &#x2019;'), "a · b 'c' ’");
assert.equal(stripHtml('<style>\np { color: red; }\n</style><p>Hi</p>'), 'Hi');
// Text someone typed as code stays text, decoded once.
assert.equal(stripHtml('&amp;lt;b&amp;gt;'), '&lt;b&gt;');
// A code we don't know is left alone.
assert.equal(stripHtml('&madeup; &#0;'), '&madeup; &#0;');

console.log('strip-html: ok');
