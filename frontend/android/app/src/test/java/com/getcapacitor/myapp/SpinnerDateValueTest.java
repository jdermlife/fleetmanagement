package com.quantech.filscore;

import org.junit.Test;

import static org.junit.Assert.*;

public class SpinnerDateValueTest {
    @Test
    public void preservesDateAndMonthFormatsWithoutTimezoneConversion() {
        assertEquals("2028-02-29", SpinnerDateValue.parse("2028-02-29", false).format(false));
        assertEquals("2026-12", SpinnerDateValue.parse("2026-12", true).format(true));
        assertEquals("0001-01-01", SpinnerDateValue.parse("0001-01-01", false).format(false));
    }

    @Test
    public void handlesLeapYearsAndMonthLengths() {
        assertEquals(29, SpinnerDateValue.daysInMonth(2000, 2));
        assertEquals(28, SpinnerDateValue.daysInMonth(1900, 2));
        assertEquals(30, SpinnerDateValue.daysInMonth(2026, 4));
        assertEquals(31, SpinnerDateValue.daysInMonth(2026, 1));
    }

    @Test
    public void clampsInitialDatesToInclusiveBounds() {
        SpinnerDateValue min = SpinnerDateValue.parse("2026-03-15", false);
        SpinnerDateValue max = SpinnerDateValue.parse("2026-07-20", false);
        assertEquals("2026-03-15", SpinnerDateValue.parse("2025-01-01", false).clamp(min, max).format(false));
        assertEquals("2026-07-20", SpinnerDateValue.parse("2027-01-01", false).clamp(min, max).format(false));
        assertEquals("2026-04-30", SpinnerDateValue.parse("2026-04-30", false).clamp(min, max).format(false));
    }

    @Test
    public void rejectsImpossibleDatesAndWrongFormats() {
        for (String value : new String[] { "2026-02-29", "2026-04-31", "2026-13-01", "0000-01-01", "12/31/2026" }) {
            assertThrows(IllegalArgumentException.class, () -> SpinnerDateValue.parse(value, false));
        }
        assertThrows(IllegalArgumentException.class, () -> SpinnerDateValue.parse("2026-12-31", true));
    }
}
