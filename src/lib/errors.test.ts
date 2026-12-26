import { errorText, isNetworkError } from './errors';

describe('isNetworkError', () => {
  it('recognizes browser and React Native network failures', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new TypeError('Load failed'))).toBe(true);
    expect(isNetworkError(new TypeError('Network request failed'))).toBe(true);
    expect(isNetworkError(new Error('NetworkError when attempting to fetch resource.'))).toBe(true);
  });

  it('does not blame the network for server answers', () => {
    expect(
      isNetworkError(
        new Error('new row violates row-level security policy for table "forum_posts"'),
      ),
    ).toBe(false);
    expect(isNetworkError(new Error('value too long for type character varying(80)'))).toBe(false);
  });
});

describe('errorText', () => {
  it('says that there is no connection in words, not in the browser’s', () => {
    expect(errorText(new Error('TypeError: Failed to fetch'))).toBe(
      'That needs a connection. Are you online?',
    );
    expect(errorText(new Error('Failed to send a request to the Edge Function'))).toMatch(
      /Are you online/,
    );
  });

  it('keeps what the server says', () => {
    expect(errorText(new Error('Not enough hours'))).toBe('Not enough hours');
    expect(errorText(new Error('Error: Only the leader can do that'))).toBe(
      'Only the leader can do that',
    );
  });

  it('never shows an empty message', () => {
    expect(errorText(new Error(''))).toBe('Something went wrong. Try again.');
  });
});
