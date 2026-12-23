import { expect, test } from 'bun:test';
import { blogEnquiry } from './blogEnquiry';

test('the blog form follows what the post is about', () => {
  expect(blogEnquiry('best-banquet-halls-patna-wedding-marriage-hall', 'Venues').service).toBe('Wedding venue (blog)');
  expect(blogEnquiry('wedding-cost-patna-bihar-budget-guide', 'Planning').cta).toBe('Get your wedding price');
  expect(blogEnquiry('engagement-ring-ceremony-halls-patna', 'Venues').eventType).toBe('engagement');
  expect(blogEnquiry('baraat-bands-patna-bihar-wedding', 'Music').service).toBe('Band / DJ (blog)');
  expect(blogEnquiry('bihari-wedding-traditions-rituals-guide', 'Culture').service).toBe('Wedding / event planning (blog)');
});
