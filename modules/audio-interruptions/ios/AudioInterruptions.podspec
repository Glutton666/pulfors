Pod::Spec.new do |s|
  s.name = 'AudioInterruptions'
  s.version = '0.1.0'
  s.summary = 'Reports calls, alarms and other system audio interruptions.'
  s.description = 'Forwards AVAudioSession interruption notifications to JavaScript.'
  s.author = 'PulFors'
  s.homepage = 'https://github.com/expo/expo'
  s.license = { :type => 'MIT' }
  s.platforms = { :ios => '15.1' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.swift_version = '5.9'
end
