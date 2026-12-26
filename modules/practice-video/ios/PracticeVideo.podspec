Pod::Spec.new do |s|
  s.name = 'PracticeVideo'
  s.version = '0.1.0'
  s.summary = 'Timelapse and replay video files for the practice camera.'
  s.description = 'Still extraction, timelapse encoding and clip joining with AVFoundation.'
  s.author = 'PulFors'
  s.homepage = 'https://github.com/expo/expo'
  s.license = { :type => 'MIT' }
  s.platforms = { :ios => '15.1' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'UIKit'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.swift_version = '5.9'
end
