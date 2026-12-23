import { expect, test } from 'bun:test';
import { blogEnquiry, blogNextLinks } from './blogEnquiry';

test('the blog form follows what the post is about', () => {
  expect(blogEnquiry('best-banquet-halls-patna-wedding-marriage-hall', 'Venues').service).toBe('Wedding venue (blog)');
  expect(blogEnquiry('wedding-cost-patna-bihar-budget-guide', 'Planning').cta).toBe('Get your wedding price');
  expect(blogEnquiry('engagement-ring-ceremony-halls-patna', 'Venues').eventType).toBe('engagement');
  expect(blogEnquiry('baraat-bands-patna-bihar-wedding', 'Music').service).toBe('Band / DJ (blog)');
  expect(blogEnquiry('bihari-wedding-traditions-rituals-guide', 'Culture').service).toBe('Wedding / event planning (blog)');
});

test('each post links on to the pages that bring enquiries', () => {
  expect(blogNextLinks('best-banquet-halls-patna-wedding-marriage-hall', 'Venues')[0].href).toBe('/cities/patna/venue');
  expect(blogNextLinks('wedding-cost-patna-bihar-budget-guide', 'Planning')[0].href).toBe('/wedding-planning-packages-patna');
  expect(blogNextLinks('engagement-ring-ceremony-halls-patna', 'Venues')[0].href).toBe('/event-planner-patna');
  for (const slug of ['a', 'bihari-wedding-traditions-rituals-guide', 'pre-wedding-shoot-locations-patna-bihar']) expect(blogNextLinks(slug, null)).toHaveLength(3);
});
