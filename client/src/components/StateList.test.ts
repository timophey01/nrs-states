import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { StateSummary } from '../types';
import StateList from './StateList.vue';

const items: StateSummary[] = ['Alabama', 'Iowa'].map((state) => ({ state, population: 1, counties: 1, detail: `/state/${state}` }));

function mountList(highlighted = new Set<string>(), selectedName: string | null = null) {
  return mount(StateList, { props: { title: 'All states', items, highlighted, selectedName } });
}

describe('StateList', () => {
  it('single click selects', async () => {
    const wrapper = mountList();
    await wrapper.findAll('button')[1]!.trigger('click', { detail: 1 });
    expect(wrapper.emitted('select')).toEqual([['Iowa']]);
    expect(wrapper.emitted('toggle')).toBeUndefined();
  });

  it('double click toggles', async () => {
    const wrapper = mountList();
    await wrapper.findAll('button')[0]!.trigger('dblclick');
    expect(wrapper.emitted('toggle')).toEqual([['Alabama']]);
  });

  it('every click selects, whatever its click count', async () => {
    const wrapper = mountList();
    await wrapper.findAll('button')[0]!.trigger('click', { detail: 1 });
    await wrapper.findAll('button')[1]!.trigger('click', { detail: 2 });
    expect(wrapper.emitted('select')).toEqual([['Alabama'], ['Iowa']]);
  });

  it('Shift+Enter toggles without selecting', async () => {
    const wrapper = mountList();
    const button = wrapper.findAll('button')[0]!;
    const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true });
    button.element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(wrapper.emitted('toggle')).toEqual([['Alabama']]);
    expect(wrapper.emitted('select')).toBeUndefined();
  });

  it('keyboard activation (Enter/Space → click with detail 0) selects', async () => {
    const wrapper = mountList();
    await wrapper.findAll('button')[0]!.trigger('click', { detail: 0 });
    expect(wrapper.emitted('select')).toEqual([['Alabama']]);
  });

  it('marks highlighted and selected states distinctly', () => {
    const wrapper = mountList(new Set(['Iowa']), 'Alabama');
    const [alabama, iowa] = wrapper.findAll('button');
    expect(alabama!.classes()).toContain('selected');
    expect(alabama!.attributes('aria-current')).toBe('true');
    expect(iowa!.classes()).toContain('highlighted');
    expect(iowa!.text()).toContain('(highlighted)');
  });

  it('shows the empty text when nothing matches', () => {
    const wrapper = mount(StateList, {
      props: { title: 'Filtered', items: [], highlighted: new Set<string>(), selectedName: null, emptyText: 'No states match the filter.' },
    });
    expect(wrapper.text()).toContain('No states match the filter.');
  });
});
