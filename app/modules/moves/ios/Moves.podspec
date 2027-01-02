Pod::Spec.new do |s|
  s.name = 'Moves'
  s.version = '1.0.0'
  s.summary = 'Movements that go on and on, carried by the phone itself'
  s.author = 'Bible Quiz'
  s.license = 'MIT'
  s.homepage = 'https://concurs.versete-biblice.ro'
  s.platforms = { :ios => '16.4' }
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
end
