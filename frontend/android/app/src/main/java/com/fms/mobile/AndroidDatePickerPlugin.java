package com.quantech.filscore;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.format.DateFormat;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.NumberPicker;
import android.widget.TextView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.text.DateFormatSymbols;
import java.util.Arrays;
import java.util.Calendar;
import java.util.GregorianCalendar;

@CapacitorPlugin(name = "AndroidDatePicker")
public class AndroidDatePickerPlugin extends Plugin {
    private AlertDialog activeDialog;

    @PluginMethod
    public void pick(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            call.reject("The Android date picker activity is unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) {
                call.reject("The Android date picker activity is unavailable");
                return;
            }
            if (activeDialog != null) {
                call.reject("A date picker is already open");
                return;
            }
            try {
                showPicker(call);
            } catch (IllegalArgumentException error) {
                call.reject("Invalid date picker options", error);
            }
        });
    }

    private void showPicker(PluginCall call) {
        String mode = call.getString("mode", "date");
        if (!"date".equals(mode) && !"month".equals(mode)) {
            throw new IllegalArgumentException("Unsupported date picker mode");
        }
        boolean monthOnly = "month".equals(mode);
        String minValue = call.getString("min", "");
        String maxValue = call.getString("max", "");
        String value = call.getString("value", "");
        SpinnerDateValue min = SpinnerDateValue.parse(
                minValue.isEmpty() ? (monthOnly ? "0001-01" : "0001-01-01") : minValue, monthOnly);
        SpinnerDateValue max = SpinnerDateValue.parse(
                maxValue.isEmpty() ? (monthOnly ? "9999-12" : "9999-12-31") : maxValue, monthOnly);
        if (min.compareTo(max) > 0) {
            throw new IllegalArgumentException("The minimum date exceeds the maximum date");
        }

        Calendar today = new GregorianCalendar();
        SpinnerDateValue initial = value.isEmpty()
                ? new SpinnerDateValue(today.get(Calendar.YEAR), today.get(Calendar.MONTH) + 1,
                        monthOnly ? 1 : today.get(Calendar.DAY_OF_MONTH))
                : SpinnerDateValue.parse(value, monthOnly);
        SpinnerDateValue[] selected = { initial.clamp(min, max) };
        boolean[] updating = { false };

        NumberPicker year = wheel(R.string.date_picker_year);
        NumberPicker month = wheel(R.string.date_picker_month);
        NumberPicker day = wheel(R.string.date_picker_day);
        String[] monthNames = DateFormatSymbols.getInstance().getShortMonths();

        Runnable updateWheels = () -> {
            updating[0] = true;
            SpinnerDateValue current = selected[0];
            setRange(year, min.year, max.year, current.year, null);
            int minMonth = current.year == min.year ? min.month : 1;
            int maxMonth = current.year == max.year ? max.month : 12;
            setRange(month, minMonth, maxMonth, current.month,
                    Arrays.copyOfRange(monthNames, minMonth - 1, maxMonth));
            int minDay = current.year == min.year && current.month == min.month ? min.day : 1;
            int maxDay = current.year == max.year && current.month == max.month
                    ? max.day : SpinnerDateValue.daysInMonth(current.year, current.month);
            setRange(day, minDay, maxDay, current.day, null);
            updating[0] = false;
        };
        updateWheels.run();
        NumberPicker.OnValueChangeListener onChange = (wheel, oldValue, newValue) -> {
            if (updating[0]) return;
            int selectedDay = monthOnly ? 1 : Math.min(day.getValue(),
                    SpinnerDateValue.daysInMonth(year.getValue(), month.getValue()));
            selected[0] = new SpinnerDateValue(year.getValue(), month.getValue(), selectedDay).clamp(min, max);
            updateWheels.run();
        };
        year.setOnValueChangedListener(onChange);
        month.setOnValueChangedListener(onChange);
        day.setOnValueChangedListener(onChange);

        LinearLayout row = new LinearLayout(getActivity());
        row.setGravity(Gravity.CENTER);
        int padding = Math.round(16 * getContext().getResources().getDisplayMetrics().density);
        row.setPadding(padding, padding, padding, padding);
        for (char field : DateFormat.getDateFormatOrder(getActivity())) {
            if (field == 'd' && !monthOnly) addWheel(row, day, R.string.date_picker_day);
            if (field == 'M') addWheel(row, month, R.string.date_picker_month);
            if (field == 'y') addWheel(row, year, R.string.date_picker_year);
        }

        boolean[] completed = { false };
        AlertDialog dialog = new AlertDialog.Builder(getActivity())
                .setTitle(monthOnly ? R.string.date_picker_select_month : R.string.date_picker_select_date)
                .setView(row)
                .setPositiveButton(android.R.string.ok, (ignored, which) -> {
                    completed[0] = true;
                    resolve(call, selected[0].format(monthOnly));
                })
                .setNegativeButton(android.R.string.cancel, null)
                .setNeutralButton(R.string.date_picker_clear, (ignored, which) -> {
                    completed[0] = true;
                    resolve(call, "");
                })
                .create();
        dialog.setOnDismissListener(ignored -> {
            activeDialog = null;
            if (!completed[0]) {
                JSObject result = new JSObject();
                result.put("cancelled", true);
                call.resolve(result);
            }
        });
        activeDialog = dialog;
        dialog.show();
    }

    private NumberPicker wheel(int label) {
        NumberPicker picker = new NumberPicker(getActivity());
        picker.setContentDescription(getContext().getString(label));
        picker.setDescendantFocusability(NumberPicker.FOCUS_BLOCK_DESCENDANTS);
        picker.setWrapSelectorWheel(false);
        return picker;
    }

    private void addWheel(LinearLayout row, NumberPicker wheel, int label) {
        LinearLayout column = new LinearLayout(getActivity());
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER);
        TextView heading = new TextView(getActivity());
        heading.setText(label);
        heading.setGravity(Gravity.CENTER);
        column.addView(heading);
        column.addView(wheel);
        row.addView(column, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
    }

    private void setRange(NumberPicker wheel, int min, int max, int value, String[] labels) {
        if (wheel.getMinValue() != min || wheel.getMaxValue() != max) {
            wheel.setDisplayedValues(null);
            wheel.setMinValue(0);
            wheel.setMaxValue(max);
            wheel.setMinValue(min);
            if (labels != null) wheel.setDisplayedValues(labels);
        }
        wheel.setValue(value);
        wheel.setWrapSelectorWheel(false);
    }

    private void resolve(PluginCall call, String value) {
        JSObject result = new JSObject();
        result.put("cancelled", false);
        result.put("value", value);
        call.resolve(result);
    }

    @Override
    protected void handleOnDestroy() {
        Activity activity = getActivity();
        if (activeDialog != null && activity != null) {
            activity.runOnUiThread(() -> {
                if (activeDialog != null) activeDialog.dismiss();
            });
        }
    }
}
