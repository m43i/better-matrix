#import <Foundation/Foundation.h>
#import "MatrixCallMedia.h"

// The engine links libwebrtc without installing its headers. As in CallRinger.swift,
// support both class names. Use the typed selector for BOOL and NSError ** arguments.
@protocol BMRTCAudioSession <NSObject>
+ (instancetype)sharedInstance;
- (void)lockForConfiguration;
- (void)unlockForConfiguration;
- (BOOL)setActive:(BOOL)active error:(NSError **)error;
@end

bool BMSetWebRTCAudioActive(bool active) {
  for (NSString *name in @[@"RTCAudioSession", @"LKRTCAudioSession"]) {
    Class<BMRTCAudioSession> type = NSClassFromString(name);
    if (![type respondsToSelector:@selector(sharedInstance)]) continue;
    id<BMRTCAudioSession> session = [type sharedInstance];
    if (![session respondsToSelector:@selector(lockForConfiguration)] ||
        ![session respondsToSelector:@selector(unlockForConfiguration)] ||
        ![session respondsToSelector:@selector(setActive:error:)]) continue;
    [session lockForConfiguration];
    BOOL success = [session setActive:active error:NULL];
    [session unlockForConfiguration];
    return success;
  }
  return false;
}
