import '../src/database';
import { sanitizeChartColor } from '../src/components/chat/widgets/InteractiveChartWidget';
import { LayaVoiceService } from '../src/services/ai/harness/voice/layaVoiceService';

describe('Live Mode Widgets & Chart Color Contrast', () => {
  it('sanitizes low-contrast white, black, or invalid chart colors to readable fallbacks', () => {
    expect(sanitizeChartColor('#FFFFFF', '#2563EB')).toBe('#2563EB');
    expect(sanitizeChartColor('#050505', '#2563EB')).toBe('#2563EB');
    expect(sanitizeChartColor('not-a-color', '#7C3AED')).toBe('#7C3AED');
    expect(sanitizeChartColor('#059669', '#2563EB')).toBe('#059669');
  });

  it('emits generated widgets to widget listeners during live voice prompts', async () => {
    const mockWidgets = [
      {
        type: 'chart',
        chartType: 'donut',
        title: 'Monthly Spending',
        data: [{ label: 'Food', value: 120 }],
      },
    ];
    const mockHarness = {
      processMessage: jest.fn().mockResolvedValue({
        text: 'Here is your **monthly spending** chart.',
        engineBadge: 'system2',
        widgets: mockWidgets,
      }),
    } as never;

    const voiceService = new LayaVoiceService(mockHarness, 'test-key', 'Gemini 3.8 Flash');
    jest.spyOn(voiceService, 'speakText').mockResolvedValue(undefined);

    const listener = jest.fn();
    const unsub = voiceService.addWidgetListener(listener);

    await voiceService.sendVoicePrompt('Show my monthly spending breakdown');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(mockWidgets);
    unsub();
  });
});
