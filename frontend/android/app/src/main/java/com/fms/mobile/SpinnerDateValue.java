package com.quantech.filscore;

import java.util.Locale;

final class SpinnerDateValue implements Comparable<SpinnerDateValue> {
    final int year;
    final int month;
    final int day;

    SpinnerDateValue(int year, int month, int day) {
        if (year < 1 || year > 9999 || month < 1 || month > 12
                || day < 1 || day > daysInMonth(year, month)) {
            throw new IllegalArgumentException("Invalid date");
        }
        this.year = year;
        this.month = month;
        this.day = day;
    }

    static SpinnerDateValue parse(String value, boolean monthOnly) {
        if (!value.matches(monthOnly ? "\\d{4}-\\d{2}" : "\\d{4}-\\d{2}-\\d{2}")) {
            throw new IllegalArgumentException("Dates must use ISO date or month format");
        }
        return new SpinnerDateValue(
                Integer.parseInt(value.substring(0, 4)),
                Integer.parseInt(value.substring(5, 7)),
                monthOnly ? 1 : Integer.parseInt(value.substring(8, 10)));
    }

    static int daysInMonth(int year, int month) {
        if (month == 2) {
            return year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) ? 29 : 28;
        }
        return month == 4 || month == 6 || month == 9 || month == 11 ? 30 : 31;
    }

    SpinnerDateValue clamp(SpinnerDateValue min, SpinnerDateValue max) {
        return compareTo(min) < 0 ? min : compareTo(max) > 0 ? max : this;
    }

    String format(boolean monthOnly) {
        return monthOnly
                ? String.format(Locale.ROOT, "%04d-%02d", year, month)
                : String.format(Locale.ROOT, "%04d-%02d-%02d", year, month, day);
    }

    @Override
    public int compareTo(SpinnerDateValue other) {
        return Integer.compare(year * 10000 + month * 100 + day,
                other.year * 10000 + other.month * 100 + other.day);
    }
}
