Pod::Spec.new do |s|
  s.name           = 'FileReceiver'
  s.version        = '0.0.2'
  s.summary        = 'Files pasted or dropped into a text field.'
  s.description    = s.summary
  s.license        = 'MIT'
  s.author         = 'Better Matrix contributors'
  s.homepage       = 'https://github.com/m43i/better-matrix'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/m43i/better-matrix.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.exclude_files = 'Tests/**'
  s.test_spec 'Tests' do |tests|
    tests.source_files = 'Tests/**/*.swift'
  end

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
