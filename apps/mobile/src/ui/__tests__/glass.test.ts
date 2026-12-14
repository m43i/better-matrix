import { light } from '../../theme/palette';
import { headerOptions } from '../shell/header';
import { glassBars, glassSheets } from '../theme';

describe('glassBars', () => {
  it('should set bars on glass from iOS 26', () => {
    expect(glassBars('ios', '26.0')).toBe(true);
  });

  it('should keep solid bars before iOS 26', () => {
    expect(glassBars('ios', '18.5')).toBe(false);
  });

  it('should keep solid bars on Android', () => {
    expect(glassBars('android', 36)).toBe(false);
  });
});

describe('glassSheets', () => {
  it('should leave sheets clear for the glass on iOS 26 while the app follows the system', () => {
    expect(glassSheets('ios', '26.1', 'system')).toBe(true);
  });

  it('should keep the palette behind sheets when the app sets its own appearance', () => {
    expect(glassSheets('ios', '26.0', 'dark')).toBe(false);
  });

  it('should keep the palette behind Android bottom sheets', () => {
    expect(glassSheets('android', 36, 'system')).toBe(false);
  });
});

describe('headerOptions', () => {
  it('should float a header on glass over the content', () => {
    expect(headerOptions(light, true)).toMatchObject({
      headerTransparent: true,
      headerStyle: { backgroundColor: 'transparent' },
    });
  });

  it('should give a header without glass the palette background', () => {
    expect(headerOptions(light, false)).toMatchObject({
      headerTransparent: false,
      headerStyle: { backgroundColor: light.bg },
    });
  });
});
