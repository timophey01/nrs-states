import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';

const states = ['Alabama', 'Iowa', 'Maine', 'Nevada'].map((state) => ({ state, population: 1, counties: 1, detail: `/state/${state}` }));
const detailOf = (state: string) => ({
  state,
  population: 1,
  countyCount: 1,
  countyPopulationTotal: 1,
  populationMatches: true,
  populationDiff: 0,
  counties: [{ county: `${state} County`, population: 1 }],
});

function stubFetch(handler: (url: string, init: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => handler(String(input), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const listNames = (wrapper: ReturnType<typeof mount>, testId: string) =>
  wrapper.get(`[data-testid="${testId}"]`).findAll('.state-name').map((n) => n.text());
const button = (wrapper: ReturnType<typeof mount>, testId: string, name: string) =>
  wrapper.get(`[data-testid="${testId}"]`).findAll('button').find((b) => b.find('.state-name').text() === name)!;

describe('App', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('with a working API', () => {
    beforeEach(() => {
      stubFetch(async (url) => {
        if (url === '/states') return Response.json(states);
        return Response.json(detailOf(decodeURIComponent(url.split('/state/')[1]!)));
      });
    });

    it('shares highlights between the lists and filters only list 2', async () => {
      const wrapper = mount(App);
      await flushPromises();

      await button(wrapper, 'list-1', 'Maine').trigger('dblclick');
      await button(wrapper, 'list-2', 'Iowa').trigger('dblclick');
      for (const list of ['list-1', 'list-2']) {
        expect(wrapper.get(`[data-testid="${list}"]`).findAll('.highlighted .state-name').map((n) => n.text())).toEqual(['Iowa', 'Maine']);
      }

      await wrapper.get('#state-search').setValue('a');
      expect(listNames(wrapper, 'list-1')).toEqual(['Alabama', 'Iowa', 'Maine', 'Nevada']);
      expect(listNames(wrapper, 'list-2')).toEqual(['Alabama', 'Iowa', 'Maine', 'Nevada']);
      await wrapper.get('#state-search').setValue('ne');
      expect(listNames(wrapper, 'list-2')).toEqual(['Nevada', 'Maine']);
      expect(listNames(wrapper, 'list-1')).toHaveLength(4);
    });
  });

  it('clicking the selected state again retries a failed detail load', async () => {
    let failDetail = true;
    const fetchMock = stubFetch(async (url) => {
      if (url === '/states') return Response.json(states);
      if (failDetail) return Response.json({ error: { message: 'Internal server error' } }, { status: 500 });
      return Response.json(detailOf('Iowa'));
    });
    const wrapper = mount(App);
    await flushPromises();

    await button(wrapper, 'list-1', 'Iowa').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="detail-panel"]').text()).toContain('Internal server error');

    failDetail = false;
    await button(wrapper, 'list-2', 'Iowa').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="detail-name"]').text()).toBe('Iowa');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up on a hanging state list and offers a retry', async () => {
    vi.useFakeTimers();
    stubFetch(
      (_url, init) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal!.reason))),
    );
    const wrapper = mount(App);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(wrapper.text()).toContain('Loading the states timed out. Please retry.');
    expect(wrapper.find('button').text()).toBe('Retry');
  });
});
