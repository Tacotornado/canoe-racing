#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verify scroll/zoom implementation in history view."""

import sys
import io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

# Verify HTML structure
with open('web/history.html', 'r') as f:
    html = f.read()

# Check for required chart-range elements
required_elements = [
    'session-detail-accel-range-track',
    'session-detail-accel-range-selection',
    'session-detail-accel-range-start',
    'session-detail-accel-range-end',
    'session-detail-gyro-range-track',
    'session-detail-gyro-range-selection',
    'session-detail-gyro-range-start',
    'session-detail-gyro-range-end',
    'session-detail-accel-range-label',
    'session-detail-gyro-range-label',
]

missing = []
for elem in required_elements:
    if elem not in html:
        missing.append(elem)

if missing:
    print('Missing HTML elements:')
    for elem in missing:
        print(f'  - {elem}')
    sys.exit(1)
else:
    print('✓ All required HTML elements present in history.html')

# Verify JavaScript functions
with open('web/history.js', 'r') as f:
    js = f.read()

required_functions = [
    'updateChartNavigator',
    'indexAtChartPointer',
    'DEFAULT_CHART_WINDOW',
    'drawSessionChart',
]

missing_funcs = []
for func in required_functions:
    if func not in js:
        missing_funcs.append(func)

if missing_funcs:
    print('Missing JavaScript functions:')
    for func in missing_funcs:
        print(f'  - {func}')
    sys.exit(1)
else:
    print('✓ All required JavaScript functions present in history.js')

# Verify scroll/zoom event handlers
event_handlers = [
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
]

missing_handlers = []
for handler in event_handlers:
    if f'"{handler}"' not in js and f"'{handler}'" not in js:
        missing_handlers.append(handler)

if missing_handlers:
    print('Missing event handlers:')
    for handler in missing_handlers:
        print(f'  - {handler}')
    sys.exit(1)
else:
    print('✓ All required event handlers present')

# Verify that view state is initialized properly
if 'accelView' not in js:
    print('✗ accelView state not found')
    sys.exit(1)
print('✓ View state properly initialized')

# Verify chart-range CSS exists
with open('web/styles.css', 'r') as f:
    css = f.read()

css_classes = [
    '.chart-range',
    '.chart-range-track',
    '.chart-range-selection',
    '.chart-range-handle',
]

missing_css = []
for css_class in css_classes:
    if css_class not in css:
        missing_css.append(css_class)

if missing_css:
    print('Missing CSS classes:')
    for css_class in missing_css:
        print(f'  - {css_class}')
    sys.exit(1)
else:
    print('✓ All required CSS classes present in styles.css')

print('\n✅ All scroll/zoom implementation checks passed!')
sys.exit(0)
