Pod::Spec.new do |s|
  s.name           = 'EmberMedia'
  s.version        = '1.0.0'
  s.summary        = 'Ember media helpers'
  s.description    = 'Trims videos without re-encoding.'
  s.license        = 'MIT'
  s.author         = 'Ember'
  s.homepage       = 'https://github.com/Ayomide716/cloudbook-circle'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
